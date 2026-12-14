#pragma once

#include "fruitsim/geometry/layered_sphere.hpp"
#include "fruitsim/geometry/mesh_geometry.hpp"

#include <utility>
#include <variant>

namespace fruitsim {

// A scene has exactly one transport geometry. Region indices run from inside out.
class Geometry {
public:
    Geometry(LayeredSphere sphere) : shape_(std::move(sphere)) {}
    Geometry(MeshGeometry mesh) : shape_(std::move(mesh)) {}

    [[nodiscard]] std::size_t region_count() const;
    [[nodiscard]] const Vec3& center() const;
    [[nodiscard]] double outer_radius_mm() const;
    [[nodiscard]] std::optional<BoundaryHit> first_entry(
        const Ray& ray, double epsilon_mm) const;
    [[nodiscard]] std::optional<BoundaryHit> next_boundary(
        const Ray& ray, int region, double epsilon_mm) const;
    [[nodiscard]] double maximum_depth_along_segment(
        const Vec3& start, const Vec3& end) const;

    // Only mesh export and sphere-only backends need the concrete shape.
    [[nodiscard]] const MeshGeometry* mesh() const { return std::get_if<MeshGeometry>(&shape_); }
    [[nodiscard]] const LayeredSphere& sphere() const { return std::get<LayeredSphere>(shape_); }

private:
    std::variant<LayeredSphere, MeshGeometry> shape_;
};

} // namespace fruitsim
