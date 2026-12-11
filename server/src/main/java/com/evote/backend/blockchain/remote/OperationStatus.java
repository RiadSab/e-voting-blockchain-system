package com.evote.backend.blockchain.remote;
import java.util.UUID;
public record OperationStatus(UUID operationId, UUID resourceId, String state, String transactionHash,
                              String blockNumber, String errorCode, String errorMessage) {
    public static OperationStatus of(ChainOperation op) {
        return new OperationStatus(op.getId(), op.getResourceId(), op.getState(), op.getTransactionHash(),
                op.getBlockNumber(), op.getErrorCode(), op.getErrorMessage());
    }
}
