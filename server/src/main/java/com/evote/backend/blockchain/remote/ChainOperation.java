package com.evote.backend.blockchain.remote;

import com.evote.backend.shared.base.BaseEntityUuid;
import jakarta.persistence.*;
import lombok.Data;
import lombok.EqualsAndHashCode;
import java.util.UUID;

@Entity @Data @EqualsAndHashCode(callSuper = true)
@Table(name = "chain_operations")
public class ChainOperation extends BaseEntityUuid {
    private String kind;
    private String path;
    @Column(columnDefinition = "text") private String payload;
    @Column(columnDefinition = "text") private String contextJson;
    private UUID resourceId;
    private String state = "queued";
    private String remoteId;
    private String transactionHash;
    private String blockNumber;
    private String errorCode;
    private String errorMessage;
    // Each retry after a failure gets a new key at the relayer.
    private Integer attempt;
}
