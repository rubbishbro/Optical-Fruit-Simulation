#pragma once

#include "fruitsim/transport/simulation.hpp"

#include <cstdint>
#include <vector>

namespace fruitsim {

struct BatchResult {
    std::uint64_t photon_count = 0;
    double reflected = 0.0;
    double transmitted = 0.0;
    std::vector<double> absorbed;
    double discarded = 0.0;
    std::uint64_t boundary_failures = 0;
    std::uint64_t max_event_terminations = 0;
    std::vector<double> radial_reflectance;
    std::vector<double> absorption_grid;
    std::vector<std::uint64_t> depth_histogram;
    std::uint64_t detected_photon_count = 0;
    double detected_weight = 0.0;
    double detected_specular_weight = 0.0;
    double detected_diffuse_weight = 0.0;
    double detected_depth_weighted_sum = 0.0;
    double detected_total_path_weighted_sum = 0.0;
    std::vector<double> detected_path_weighted_sum_by_region;
    double detected_zero_depth_weight = 0.0;
    std::vector<double> detected_depth_histogram;
    std::vector<TrajectoryPoint> trajectories;
    std::vector<std::vector<TrajectoryPoint>> detector_trajectories;
};

// A hit identifies a contribution, not necessarily a distinct launched photon.
struct DetectorHit {
    std::uint64_t photon_id;
    double entry_weight;  // Positive for an entry reflection, zero for a tissue return.
};

using HitSink = std::function<void(DetectorHit)>;

} // namespace fruitsim
