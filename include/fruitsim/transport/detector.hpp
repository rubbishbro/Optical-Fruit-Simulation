#pragma once

#include "fruitsim/vec3.hpp"

#include <string>

namespace fruitsim {

struct CircularDetector {
    bool enabled = false;
    std::string type = "circular";
    Vec3 center_mm{};
    // Points from the detector toward the sample. Accepted light propagates
    // approximately along -axis on its way from the sample to the detector.
    Vec3 axis{0.0, 0.0, 1.0};
    double radius_mm = 0.0;
    double acceptance_half_angle_deg = 90.0;
    double numerical_aperture = -1.0;
};

// Tests the ray after it has escaped into the exterior medium. The detector
// axis points toward the sample, so accepted rays travel within the cone
// around -axis.
[[nodiscard]] bool detector_accepts(
    const CircularDetector& detector, const Vec3& escape_position_mm,
    const Vec3& exterior_direction, double epsilon_mm = 1.0e-9);

// Detector NA is defined in the exterior medium: NA = n_exterior*sin(theta).
[[nodiscard]] double detector_acceptance_half_angle_degrees(
    double numerical_aperture, double exterior_refractive_index);

} // namespace fruitsim
