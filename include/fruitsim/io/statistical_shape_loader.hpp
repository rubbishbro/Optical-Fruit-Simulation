#pragma once

#include "fruitsim/geometry/statistical_fuji_shape.hpp"

#include <filesystem>
#include <iosfwd>

namespace fruitsim {

[[nodiscard]] StatisticalFujiShape load_statistical_fuji_shape(
    const std::filesystem::path& path);

[[nodiscard]] StatisticalFujiShape read_statistical_fuji_shape(std::istream& stream);

} // namespace fruitsim
