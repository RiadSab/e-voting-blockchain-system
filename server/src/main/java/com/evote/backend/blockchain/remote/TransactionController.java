package com.evote.backend.blockchain.remote;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;
@RestController @RequiredArgsConstructor
@RequestMapping("/api/admin/transactions")
public class TransactionController {
    private final TransactionCoordinator coordinator;
    @GetMapping("/{id}") public OperationStatus status(@PathVariable UUID id) { return coordinator.status(id); }
}
