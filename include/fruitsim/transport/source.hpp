#pragma once

#include "fruitsim/random.hpp"
#include "fruitsim/vec3.hpp"

#include <string>

namespace fruitsim {

struct PhotonSource {
    std::string type = "pencil";
    Vec3 position_mm{};
    Vec3 direction{0.0, 0.0, 1.0};
    double gaussian_sigma_mm = 0.0;
    Vec3 ring_plane_normal{0.0, 0.0, 1.0};
    double ring_radius_mm = 0.0;
    double ring_width_mm = 0.0;
    std::string direction_mode = "fixed";
    Vec3 target_mm{};
    std::string spatial_sampling = "uniform_azimuth";
};

struct SourceLaunch {
    Vec3 position_mm{};
    Vec3 direction{0.0, 0.0, 1.0};
};

// Public for deterministic source-geometry tests and future instrument tools.
[[nodiscard]] SourceLaunch sample_source_launch(
    const PhotonSource& source, CounterRng& rng);

} // namespace fruitsim
