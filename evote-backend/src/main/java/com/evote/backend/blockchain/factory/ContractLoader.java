package com.evote.backend.blockchain.factory;

import com.evote.backend.blockchain.config.DeploymentsInfo;
import com.evote.backend.blockchain.contract.Election;
import com.evote.backend.blockchain.contract.Semaphore;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.web3j.protocol.Web3j;
import org.web3j.tx.TransactionManager;
import org.web3j.tx.gas.ContractGasProvider;

@Service
@RequiredArgsConstructor
public class ContractLoader {
    private final Web3j web3j;
    private final TransactionManager txManager;
    private final ContractGasProvider gasProvider;
    private final DeploymentsInfo deploymentsInfo;


    public Election loadElectionContract(String contractAddress) {
        return Election.load(contractAddress, web3j, txManager, gasProvider);
    }

    public Semaphore loadSemaphoreContract() {
        String contractAddress = deploymentsInfo.getSemaphoreAddress();
        return Semaphore.load(contractAddress, web3j, txManager, gasProvider);
    }

    public Semaphore loadSemaphoreContract(String contractAddress) {
        return Semaphore.load(contractAddress, web3j, txManager, gasProvider);
    }
}