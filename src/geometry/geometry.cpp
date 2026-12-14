#include "fruitsim/geometry/geometry.hpp"

namespace fruitsim {

std::size_t Geometry::region_count() const
{
    return std::visit([](const auto& shape) { return shape.region_count(); }, shape_);
}

const Vec3& Geometry::center() const
{
    return std::visit([](const auto& shape) -> const Vec3& { return shape.center(); }, shape_);
}

double Geometry::outer_radius_mm() const
{
    return std::visit([](const auto& shape) { return shape.outer_radius_mm(); }, shape_);
}

std::optional<BoundaryHit> Geometry::first_entry(const Ray& ray, double epsilon_mm) const
{
    return std::visit([&](const auto& shape) {
        return shape.first_entry(ray, epsilon_mm);
    }, shape_);
}

std::optional<BoundaryHit> Geometry::next_boundary(
    const Ray& ray, int region, double epsilon_mm) const
{
    return std::visit([&](const auto& shape) {
        return shape.next_boundary(ray, region, epsilon_mm);
    }, shape_);
}

double Geometry::maximum_depth_along_segment(const Vec3& start, const Vec3& end) const
{
    return std::visit([&](const auto& shape) {
        return shape.maximum_depth_along_segment(start, end);
    }, shape_);
}

} // namespace fruitsim
