#pragma once

#include "fruitsim/transport/batch.hpp"

namespace fruitsim {

[[nodiscard]] BatchResult simulate_batch(
    const SimulationProblem& problem, std::size_t wavelength_index,
    std::uint64_t first_photon, std::uint64_t photon_count);

} // namespace fruitsim
