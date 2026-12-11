package com.evote.backend.blockchain.remote;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.UUID;
public interface ChainOperationRepository extends JpaRepository<ChainOperation, UUID> {
    List<ChainOperation> findTop50ByStateNotInOrderByCreatedAtAsc(List<String> states);
}
