#pragma once

#include "fruitsim/transport/simulation.hpp"

namespace fruitsim {

// Raw host accumulators. CPU and CUDA retain their own reduction order.
struct WavelengthStatistics {
    WavelengthStatistics(const Scene& scene, const ScoringOptions& scoring);
    std::vector<std::uint64_t> depth_histogram;
    std::vector<double> detected_depth_histogram;
    std::vector<double> batch_reflectance;
    std::vector<double> batch_transmittance;
    double detected_depth_weighted_sum = 0.0;
    double detected_total_path_weighted_sum = 0.0;
    std::vector<double> detected_path_weighted_sum_by_region;
    double detected_zero_depth_weight = 0.0;

    void finalize(const Scene& scene, WavelengthResult& result) const;
};

} // namespace fruitsim
