#include "fruitsim/transport/monte_carlo.hpp"
#include "photon_scoring.hpp"
#include "fruitsim/transport/trace_sampling.hpp"

#include "fruitsim/optics/optics.hpp"
#include "fruitsim/random.hpp"
#include "fruitsim/transport/source.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace fruitsim {

namespace {

bool survives_roulette(PhotonState& photon, const ExecutionOptions& options, CounterRng& rng)
{
    if (photon.weight >= options.roulette_threshold) return true;
    if (rng.uniform_open() > options.roulette_survival) return false;
    photon.weight /= options.roulette_survival;
    return true;
}

template<class Shape>
struct BatchTransport {
    const Shape& geometry;
    const ExecutionOptions& execution;
    double exterior_index;
    const SpectralMedium& spectrum;
    BatchResult& result;

    double medium_index(int region) const
    {
        return region == kExteriorRegion
            ? exterior_index
            : spectrum.regions.at(static_cast<std::size_t>(region)).refractive_index;
    }

    bool enter_sample(PhotonState& photon, const BoundaryHit& entry, PhotonScoring& scoring) const;
    void interact_at_boundary(PhotonState& photon, const BoundaryHit& hit,
        PhotonScoring& scoring, CounterRng& rng) const;
    void propagate(PhotonState& photon, const BoundaryHit& entry,
        PhotonScoring& scoring, CounterRng& rng) const;
};

template<class Shape>
bool scatter_at_collision(const Shape& geometry, PhotonState& photon, const OpticalProperties& medium, double distance,
    PhotonScoring& scoring, CounterRng& rng)
{
    photon.position_mm += distance * photon.direction;
    scoring.record_segment(photon, distance, geometry);
    const double absorbed = photon.weight * medium.mu_a_mm_inv / medium.mu_t_mm_inv();
    scoring.record_absorption(photon, absorbed);
    photon.weight -= absorbed;
    ++photon.event_count;
    scoring.record_point(photon);
    if (medium.mu_s_mm_inv <= 0.0 || photon.weight <= 0.0) return false;

    photon.direction = scatter_henyey_greenstein(photon.direction, medium.g, rng);
    return true;
}

template<class Shape>
bool BatchTransport<Shape>::enter_sample(
    PhotonState& photon, const BoundaryHit& entry, PhotonScoring& scoring) const
{
    const double exterior = exterior_index;
    const double inside = medium_index(entry.to_region);
    const auto fresnel = fresnel_unpolarized(
        dot(photon.direction, entry.normal_from_current), exterior, inside);
    scoring.record_entry(photon, entry.normal_from_current, fresnel.reflectance);
    photon.weight = 1.0 - fresnel.reflectance;
    if (photon.weight <= 0.0) return false;

    photon.direction = refract_direction(
        photon.direction, entry.normal_from_current, exterior, inside);
    photon.position_mm += execution.boundary_epsilon_mm * photon.direction;
    photon.region = entry.to_region;
    photon.entered_tissue = true;
    scoring.record_point(photon);
    return true;
}

template<class Shape>
void BatchTransport<Shape>::interact_at_boundary(PhotonState& photon, const BoundaryHit& hit,
    PhotonScoring& scoring, CounterRng& rng) const
{
    photon.position_mm = hit.position;
    scoring.record_segment(photon, hit.distance_mm, geometry);
    const double n1 = medium_index(photon.region);
    const double n2 = medium_index(hit.to_region);
    const Vec3& normal = hit.normal_from_current;
    const auto fresnel = fresnel_unpolarized(dot(photon.direction, normal), n1, n2);
    ++photon.event_count;
    if (fresnel.total_internal_reflection || rng.uniform_open() < fresnel.reflectance) {
        photon.direction = reflect_direction(photon.direction, normal);
    } else {
        photon.direction = refract_direction(photon.direction, normal, n1, n2);
        photon.region = hit.to_region;
    }

    photon.position_mm += execution.boundary_epsilon_mm * photon.direction;
    scoring.record_point(photon);
}

template<class Shape>
void BatchTransport<Shape>::propagate(PhotonState& photon, const BoundaryHit& entry,
    PhotonScoring& scoring, CounterRng& rng) const
{
    const auto& options = execution;
    const Vec3 incident_direction = photon.direction;
    if (!enter_sample(photon, entry, scoring)) return;

    double optical_depth = -std::log(rng.uniform_open());
    while (photon.event_count < options.max_events) {
        const auto boundary = geometry.next_boundary(
            Ray{photon.position_mm, photon.direction}, photon.region, options.boundary_epsilon_mm);
        if (!boundary) {
            ++result.boundary_failures;
            break;
        }

        const auto& medium = spectrum.regions.at(static_cast<std::size_t>(photon.region));
        const double mu_t = medium.mu_t_mm_inv();
        const double collision_distance = mu_t > 0.0
            ? optical_depth / mu_t : std::numeric_limits<double>::infinity();
        const bool collision = collision_distance < boundary->distance_mm;
        if (collision) {
            if (!scatter_at_collision(geometry, photon, medium, collision_distance, scoring, rng)) {
                return;
            }
        } else {
            optical_depth = std::max(0.0, optical_depth - mu_t * boundary->distance_mm);
            interact_at_boundary(photon, *boundary, scoring, rng);
            if (photon.region == kExteriorRegion) {
                photon.escaped = true;
                scoring.record_escape(photon, *boundary, entry.position, incident_direction);
                return;
            }
        }

        // Reflection and refraction carry the remaining optical depth. At the
        // event limit the original algorithm still runs roulette before stopping.
        const bool at_limit = photon.event_count == options.max_events;
        if (!collision && !at_limit) continue;
        if (!survives_roulette(photon, options, rng)) break;
        if (at_limit) {
            ++result.max_event_terminations;
            break;
        }
        optical_depth = -std::log(rng.uniform_open());
    }
    result.discarded += photon.weight;
}

template<class Shape>
BatchResult run_batch(const Shape& geometry, const Scene& scene, const ExecutionOptions& execution,
    const ScoringOptions& options, std::size_t wavelength, std::uint64_t first,
    std::uint64_t count, const HitSink& on_hit)
{
    const auto& spectrum = scene.spectra.at(wavelength);
    BatchResult result;
    result.photon_count = count;
    result.absorbed.resize(scene.region_count());
    result.radial_reflectance.resize(options.radial_bins);
    result.depth_histogram.resize(options.depth_bins);
    result.detected_depth_histogram.resize(options.depth_bins);
    result.detected_path_weighted_sum_by_region.resize(scene.region_count());
    const auto size = options.grid_size;
    result.absorption_grid.resize(size * size * size);

    const BatchTransport<Shape> transport{geometry, execution, scene.exterior_refractive_index,
        spectrum, result};
    const ScoringContext context{options, scene.detector, geometry.center(),
        geometry.outer_radius_mm(), execution.boundary_epsilon_mm, on_hit};
    for (std::uint64_t offset = 0; offset < count; ++offset) {
        const auto id = first + offset;
        CounterRng rng(execution.seed + wavelength, id);
        const auto launch = sample_source_launch(scene.source, rng);
        const auto entry = geometry.first_entry(
            Ray{launch.position_mm, launch.direction}, context.epsilon);
        if (!entry) {
            result.discarded += 1.0;
            ++result.depth_histogram[0];
            continue;
        }
        PhotonState photon;
        photon.photon_id = id;
        photon.wavelength_index = wavelength;
        photon.position_mm = entry->position;
        photon.direction = launch.direction;
        PhotonScoring scoring(context, result, id);
        transport.propagate(photon, *entry, scoring, rng);
        scoring.finish();
    }
    return result;
}

} // namespace

BatchResult transport_batch(const SimulationProblem& problem, const ScoringOptions& options,
    std::size_t wavelength, std::uint64_t first, std::uint64_t count, const HitSink& on_hit)
{
    const auto& geometry = problem.geometry();
    if (const auto* mesh = geometry.mesh()) {
        return run_batch(*mesh, problem, problem.execution, options, wavelength, first, count, on_hit);
    }
    return run_batch(geometry.sphere(), problem, problem.execution, options,
        wavelength, first, count, on_hit);
}

BatchResult simulate_batch(const SimulationProblem& problem, std::size_t wavelength,
    std::uint64_t first, std::uint64_t count)
{
    TraceSampler sampler(problem, wavelength);
    HitSink on_hit;
    if (sampler.enabled()) on_hit = [&](DetectorHit hit) { sampler.consider(hit); };
    auto batch = transport_batch(problem, problem.scoring, wavelength, first, count, on_hit);
    batch.detector_trajectories = sampler.replay();
    return batch;
}

} // namespace fruitsim
