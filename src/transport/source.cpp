#include "fruitsim/transport/source.hpp"

#include <algorithm>
#include <cmath>

namespace fruitsim {

namespace {
constexpr double kPi = 3.14159265358979323846;
} // namespace

SourceLaunch sample_source_launch(const PhotonSource& source, CounterRng& rng)
{
    SourceLaunch launch{source.position_mm, source.direction.normalize()};
    if (source.type == "pencil") return launch;

    const Vec3 plane_normal = source.type == "ring"
        ? source.ring_plane_normal.normalize() : launch.direction;
    const Vec3 helper = std::abs(plane_normal.z()) < 0.999
        ? Vec3{0.0, 0.0, 1.0} : Vec3{1.0, 0.0, 0.0};
    const Vec3 u = cross(helper, plane_normal).normalize();
    const Vec3 v = cross(plane_normal, u);

    if (source.type == "gaussian") {
        const double radius = source.gaussian_sigma_mm
            * std::sqrt(-2.0 * std::log(rng.uniform_open()));
        const double phi = 2.0 * kPi * rng.uniform_open();
        launch.position_mm += radius * std::cos(phi) * u
            + radius * std::sin(phi) * v;
        return launch;
    }

    // The ring draws azimuth first. A zero-width ring consumes no radial draw.
    const double phi = 2.0 * kPi * rng.uniform_open();
    double radius = source.ring_radius_mm;
    if (source.ring_width_mm > 0.0) {
        const double inner = std::max(0.0,
            source.ring_radius_mm - 0.5 * source.ring_width_mm);
        const double outer = source.ring_radius_mm + 0.5 * source.ring_width_mm;
        radius = std::sqrt(inner * inner
            + rng.uniform_open() * (outer * outer - inner * inner));
    }
    launch.position_mm += radius * std::cos(phi) * u
        + radius * std::sin(phi) * v;
    if (source.direction_mode == "aim_at") {
        launch.direction = (source.target_mm - launch.position_mm).normalize();
    }
    return launch;
}

} // namespace fruitsim
