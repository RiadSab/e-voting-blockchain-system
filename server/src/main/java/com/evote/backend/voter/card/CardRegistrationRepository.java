package com.evote.backend.voter.card;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface CardRegistrationRepository extends JpaRepository<CardRegistration, UUID> {
    Optional<CardRegistration> findByElectionIdAndCardHash(UUID electionId, String cardHash);

    Optional<CardRegistration> findByElectionIdAndUserSub(UUID electionId, String userSub);
}
