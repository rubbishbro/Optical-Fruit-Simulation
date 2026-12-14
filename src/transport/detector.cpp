#include "fruitsim/transport/detector.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace fruitsim {

namespace {
constexpr double kPi = 3.14159265358979323846;
} // namespace

bool detector_accepts(
    const CircularDetector& detector, const Vec3& escape_position_mm,
    const Vec3& exterior_direction, double epsilon_mm)
{
    if (!detector.enabled) return false;
    const Vec3 axis = detector.axis.normalize();
    const Vec3 direction = exterior_direction.normalize();
    const double cosine_limit = std::cos(
        detector.acceptance_half_angle_deg * kPi / 180.0);
    if (dot(direction, -axis) + 1.0e-12 < cosine_limit) return false;
    const double denominator = dot(direction, axis);
    if (std::abs(denominator) <= 1.0e-14) return false;
    const double distance = dot(detector.center_mm - escape_position_mm, axis)
        / denominator;
    if (distance < -epsilon_mm) return false;
    const Vec3 hit = escape_position_mm + std::max(0.0, distance) * direction;
    const Vec3 offset = hit - detector.center_mm;
    const Vec3 radial = offset - dot(offset, axis) * axis;
    return radial.squared_norm()
        <= detector.radius_mm * detector.radius_mm + epsilon_mm * epsilon_mm;
}

double detector_acceptance_half_angle_degrees(
    double numerical_aperture, double exterior_refractive_index)
{
    if (exterior_refractive_index <= 0.0 || numerical_aperture < 0.0
        || numerical_aperture > exterior_refractive_index) {
        throw std::invalid_argument(
            "Detector numerical aperture must be in [0, exterior refractive index]");
    }
    return std::asin(numerical_aperture / exterior_refractive_index)
        * 180.0 / kPi;
}

} // namespace fruitsim
