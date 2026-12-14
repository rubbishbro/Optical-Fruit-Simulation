#pragma once

#include "fruitsim/geometry/boundary.hpp"

#include <cstddef>
#include <optional>
#include <vector>

namespace fruitsim {

class LayeredSphere {
public:
    LayeredSphere(Vec3 center, std::vector<double> radii_mm);

    [[nodiscard]] const Vec3& center() const { return center_; }
    [[nodiscard]] std::size_t region_count() const { return radii_mm_.size(); }
    [[nodiscard]] const std::vector<double>& radii_mm() const { return radii_mm_; }
    [[nodiscard]] double outer_radius_mm() const { return radii_mm_.back(); }
    // Geometry-defined inward distance from the outer surface. Points outside
    // the domain report zero; the sphere center reports outer_radius_mm().
    [[nodiscard]] double depth_from_outer_surface(const Vec3& point) const;
    [[nodiscard]] double maximum_depth_along_segment(
        const Vec3& start, const Vec3& end) const;
    [[nodiscard]] int region_at(const Vec3& point, double tolerance_mm = 1.0e-9) const;
    [[nodiscard]] std::optional<BoundaryHit> next_boundary(
        const Ray& ray, int current_region, double epsilon_mm = 1.0e-8) const;
    [[nodiscard]] std::optional<BoundaryHit> first_entry(
        const Ray& ray, double epsilon_mm = 1.0e-8) const;

private:
    [[nodiscard]] std::vector<double> positive_intersections(
        const Ray& ray, double radius_mm, double epsilon_mm) const;

    Vec3 center_{};
    std::vector<double> radii_mm_;
};

} // namespace fruitsim
