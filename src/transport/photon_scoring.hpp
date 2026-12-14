#pragma once

#include "fruitsim/transport/batch.hpp"

#include <algorithm>

namespace fruitsim {

struct ScoringContext {
    const ScoringOptions& options;
    const CircularDetector& detector;
    const Vec3& center;
    double radius;
    double epsilon;
    const HitSink& on_hit;
};

// One instance per incident photon. The transport loop owns the photon and RNG.
class PhotonScoring {
public:
    PhotonScoring(const ScoringContext& context, BatchResult& batch, std::uint64_t photon_id);

    void record_entry(const PhotonState& photon, const Vec3& normal, double reflectance);
    // Score before refraction, using the incident direction and region.
    template<class Shape>
    void record_segment(const PhotonState& endpoint, double distance_mm, const Shape& shape)
    {
        path_by_region_mm_.at(static_cast<std::size_t>(endpoint.region)) += distance_mm;
        const Vec3 start = endpoint.position_mm - distance_mm * endpoint.direction;
        maximum_depth_mm_ = std::max(maximum_depth_mm_,
            shape.maximum_depth_along_segment(start, endpoint.position_mm));
    }
    void record_absorption(const PhotonState& photon, double absorbed);
    void record_point(const PhotonState& photon);
    void record_escape(const PhotonState& photon, const BoundaryHit& boundary,
        const Vec3& entry_position, const Vec3& incident_direction);
    void finish();

private:
    void record_detection(double weight);
    [[nodiscard]] std::size_t depth_bin() const;

    const ScoringContext& context_;
    BatchResult& batch_;
    double maximum_depth_mm_ = 0.0;
    std::vector<double> path_by_region_mm_;
    const bool save_trajectory_;
    const std::size_t trajectory_start_;
    bool detected_at_entry_ = false;
};

} // namespace fruitsim
