#pragma once

#include "fruitsim/transport/batch.hpp"

namespace fruitsim {

// Report contributions in launch order without retaining paths of rejected photons.
BatchResult transport_batch(const SimulationProblem& problem, const ScoringOptions& options,
    std::size_t wavelength, std::uint64_t first, std::uint64_t count, const HitSink& on_hit);

class TraceSampler {
public:
    TraceSampler(const SimulationProblem& problem, std::size_t wavelength);
    bool enabled() const { return limit_ > 0; }
    void consider(DetectorHit hit);
    std::vector<std::vector<TrajectoryPoint>> replay() const;

private:
    const SimulationProblem& problem_;
    std::size_t wavelength_;
    std::size_t limit_;
    CounterRng rng_;
    std::uint64_t seen_ = 0;
    std::vector<DetectorHit> selected_;
};

} // namespace fruitsim
