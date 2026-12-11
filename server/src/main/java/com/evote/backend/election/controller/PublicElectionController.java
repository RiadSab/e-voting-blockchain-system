package com.evote.backend.election.controller;

import com.evote.backend.election.dto.ElectionView;
import com.evote.backend.election.service.ElectionService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/public/elections")
public class PublicElectionController {
    private final ElectionService elections;

    @GetMapping
    public List<ElectionView> list() {
        return elections.list();
    }

    @GetMapping("/{id}")
    public ElectionView get(@PathVariable UUID id) {
        return elections.get(id);
    }
}
