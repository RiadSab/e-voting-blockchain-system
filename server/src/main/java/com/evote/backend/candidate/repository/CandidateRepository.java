package com.evote.backend.candidate.repository;

import com.evote.backend.candidate.entity.Candidate;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface CandidateRepository extends JpaRepository<Candidate, UUID> {
    List<Candidate> findAllByOrderByCreatedAtDesc();

    Optional<Candidate> findByCreationKey(UUID creationKey);
}
