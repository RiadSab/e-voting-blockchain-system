package com.evote.backend.election.controller;
import com.evote.backend.election.dto.ElectionCreateRequest;
import com.evote.backend.election.service.ElectionService;
import com.evote.backend.blockchain.remote.OperationStatus;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;
@RestController @RequiredArgsConstructor
@RequestMapping("/api/admin/elections")
public class AdminElectionController {
    private final ElectionService elections;
    @PostMapping public ResponseEntity<OperationStatus> create(@RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody ElectionCreateRequest request) {
        return ResponseEntity.accepted().body(elections.createElection(request,key));
    }
}
