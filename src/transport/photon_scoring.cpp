#include "photon_scoring.hpp"

#include "fruitsim/optics/optics.hpp"
#include "fruitsim/transport/detector.hpp"

#include <algorithm>
#include <cmath>
#include <utility>

namespace fruitsim {

namespace {

std::size_t grid_index(const ScoringContext& context, const Vec3& point)
{
    const std::size_t size = context.options.grid_size;
    const double radius = context.radius;
    const Vec3 local = point - context.center;
    const auto axis = [size, radius](double value) {
        const double normalized = (value + radius) / (2.0 * radius);
        const auto index = static_cast<long long>(std::floor(normalized * size));
        return static_cast<std::size_t>(std::clamp<long long>(index, 0, size - 1));
    };
    const std::size_t x = axis(local.x());
    const std::size_t y = axis(local.y());
    const std::size_t z = axis(local.z());
    return (z * size + y) * size + x;
}

std::size_t radial_bin(
    const ScoringContext& context, const Vec3& point, const Vec3& entry,
    const Vec3& source_axis)
{
    const Vec3 axis = source_axis.normalize();
    const Vec3 offset = point - entry;
    const Vec3 radial = offset - dot(offset, axis) * axis;
    const double radius = radial.norm();
    const double scaled = radius / context.options.radial_max_mm
        * static_cast<double>(context.options.radial_bins);
    return std::min(
        context.options.radial_bins - 1,
        static_cast<std::size_t>(std::max(0.0, std::floor(scaled))));
}

} // namespace

PhotonScoring::PhotonScoring(
    const ScoringContext& context, BatchResult& batch, std::uint64_t photon_id)
    : context_(context), batch_(batch), path_by_region_mm_(batch.absorbed.size(), 0.0),
      save_trajectory_(photon_id < context.options.trajectory_limit
          && context.options.trajectory_mode != "detector_only"),
      trajectory_start_(batch.trajectories.size())
{
}

void PhotonScoring::record_entry(const PhotonState& photon, const Vec3& normal, double reflectance)
{
    batch_.reflected += reflectance;
    batch_.radial_reflectance[0] += reflectance;
    if (reflectance <= 0.0 || !detector_accepts(context_.detector, photon.position_mm,
            reflect_direction(photon.direction, normal), context_.epsilon)) {
        return;
    }

    // The specular branch has no path inside the sample and a separate one-point trace.
    detected_at_entry_ = true;
    batch_.detected_specular_weight += reflectance;
    record_detection(reflectance);
    if (context_.on_hit) context_.on_hit({photon.photon_id, reflectance});
}

void PhotonScoring::record_absorption(const PhotonState& photon, double absorbed)
{
    batch_.absorbed[static_cast<std::size_t>(photon.region)] += absorbed;
    if (!batch_.absorption_grid.empty() && absorbed > 0.0) {
        batch_.absorption_grid[grid_index(context_, photon.position_mm)] += absorbed;
    }
}

void PhotonScoring::record_point(const PhotonState& photon)
{
    if (!save_trajectory_) return;
    batch_.trajectories.push_back({photon.photon_id, photon.event_count, photon.position_mm,
        photon.weight, photon.region, detected_at_entry_, detected_at_entry_});
}

void PhotonScoring::record_escape(const PhotonState& photon, const BoundaryHit& boundary,
    const Vec3& entry_position, const Vec3& incident_direction)
{
    if (dot(boundary.normal_from_current, incident_direction) >= 0.0) {
        batch_.transmitted += photon.weight;
        return;
    }

    batch_.reflected += photon.weight;
    const auto bin = radial_bin(context_, boundary.position, entry_position, incident_direction);
    batch_.radial_reflectance[bin] += photon.weight;
    if (photon.weight <= 0.0 || !detector_accepts(context_.detector, boundary.position,
            photon.direction, context_.epsilon)) {
        return;
    }

    batch_.detected_diffuse_weight += photon.weight;
    record_detection(photon.weight);

    for (auto i = trajectory_start_; i < batch_.trajectories.size(); ++i) {
        batch_.trajectories[i].detector_accepted = true;
    }
    if (context_.on_hit) context_.on_hit({photon.photon_id, 0.0});
}

void PhotonScoring::record_detection(double weight)
{
    ++batch_.detected_photon_count;
    batch_.detected_weight += weight;
    batch_.detected_depth_weighted_sum += weight * maximum_depth_mm_;
    double total_path_mm = 0.0;
    for (std::size_t region = 0; region < path_by_region_mm_.size(); ++region) {
        total_path_mm += path_by_region_mm_[region];
        batch_.detected_path_weighted_sum_by_region[region] +=
            weight * path_by_region_mm_[region];
    }
    batch_.detected_total_path_weighted_sum += weight * total_path_mm;
    if (maximum_depth_mm_ <= 0.0) {
        batch_.detected_zero_depth_weight += weight;
    } else {
        batch_.detected_depth_histogram[depth_bin()] += weight;
    }
}

std::size_t PhotonScoring::depth_bin() const
{
    const auto bins = context_.options.depth_bins;
    const double fraction = maximum_depth_mm_ / context_.radius;
    return std::min(bins - 1, static_cast<std::size_t>(fraction * static_cast<double>(bins)));
}

void PhotonScoring::finish()
{
    ++batch_.depth_histogram[depth_bin()];
}

} // namespace fruitsim
