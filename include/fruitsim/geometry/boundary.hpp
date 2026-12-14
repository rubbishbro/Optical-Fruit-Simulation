#pragma once

#include "fruitsim/ray.hpp"

namespace fruitsim {

constexpr int kExteriorRegion = -1;

struct BoundaryHit {
    double distance_mm = 0.0;
    Vec3 position{};
    Vec3 normal_from_current{};
    int from_region = kExteriorRegion;
    int to_region = kExteriorRegion;
};

} // namespace fruitsim
