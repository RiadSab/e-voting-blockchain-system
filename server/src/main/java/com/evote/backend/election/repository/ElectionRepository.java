package com.evote.backend.election.repository;

import com.evote.backend.election.entity.Election;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface ElectionRepository extends JpaRepository<Election, UUID> {
    List<Election> findAllByOrderByCreatedAtDesc();
}
