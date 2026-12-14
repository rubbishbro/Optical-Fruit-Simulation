#pragma once

#include "fruitsim/transport/simulation.hpp"

#include <filesystem>

namespace fruitsim {

// Returns the SHA-256 of the replayable JSON written to path.
std::string write_effective_config(const SimulationProblem& problem, const std::string& backend,
    const std::filesystem::path& path);

void write_simulation_results(
    const SimulationProblem& problem, const SimulationResult& result,
    const std::filesystem::path& output_directory);

} // namespace fruitsim
