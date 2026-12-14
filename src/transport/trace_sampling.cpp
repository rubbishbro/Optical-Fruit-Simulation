#include "fruitsim/transport/trace_sampling.hpp"

#include <limits>
#include <stdexcept>

namespace fruitsim {

TraceSampler::TraceSampler(const SimulationProblem& problem, std::size_t wavelength)
    : problem_(problem), wavelength_(wavelength),
      limit_(problem.scoring.detector_trajectory_limit),
      rng_(problem.execution.seed + wavelength, std::numeric_limits<std::uint64_t>::max() - wavelength)
{
}

void TraceSampler::consider(DetectorHit hit)
{
    if (!enabled()) return;
    ++seen_;
    if (selected_.size() < limit_) {
        selected_.push_back(hit);
        return;
    }
    const auto slot = static_cast<std::uint64_t>(rng_.uniform_open() * static_cast<double>(seen_));
    if (slot < limit_) selected_[slot] = hit;
}

std::vector<std::vector<TrajectoryPoint>> TraceSampler::replay() const
{
    std::vector<std::vector<TrajectoryPoint>> traces;
    traces.reserve(selected_.size());
    ScoringOptions options;
    options.trajectory_limit = std::numeric_limits<std::size_t>::max();
    for (const auto& hit : selected_) {
        if (hit.entry_weight > 0.0) {
            CounterRng rng(problem_.execution.seed + wavelength_, hit.photon_id);
            const auto launch = sample_source_launch(problem_.source, rng);
            const auto entry = problem_.geometry().first_entry(
                Ray{launch.position_mm, launch.direction}, problem_.execution.boundary_epsilon_mm);
            if (!entry) throw std::logic_error("Cannot replay selected entry");
            traces.push_back({{hit.photon_id, 0, entry->position, hit.entry_weight,
                kExteriorRegion, true, true}});
        } else {
            // Philox gives this photon the original stream. Scratch tallies never enter reduction.
            auto replay = transport_batch(problem_, options, wavelength_, hit.photon_id, 1, {});
            traces.push_back(std::move(replay.trajectories));
        }
    }
    return traces;
}

} // namespace fruitsim
