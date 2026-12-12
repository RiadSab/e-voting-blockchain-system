// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Election} from "./Election.sol";

contract ElectionFactory {
    event ElectionCreated(
        uint256 indexed electionId,
        address indexed electionAddress,
        bytes32 metadataHash,
        string ipfsCid,
        uint256 startTime,
        uint256 endTime
    );

    // starts at 1 for clarity
    uint256 public electionCount;

    mapping(uint256 => address) public elections;

    address public electoralAuthority;
    address public semaphore;

    modifier onlyAuthority() {
        _onlyAuthority();
        _;
    }

    error NotAuthority();
    error ZeroAddress();
    error MissingCid();
    error VotingEndsInPast();

    function _onlyAuthority() internal view {
        if (msg.sender != electoralAuthority) revert NotAuthority();
    }

    constructor(
        address _electoralAuthority,
        address _semaphore
    ){
        electoralAuthority = _electoralAuthority;
        semaphore = _semaphore;
        electionCount = 1;
    }

    function setElectoralAuthority(address _authority) external onlyAuthority {
        if (_authority == address(0)) revert ZeroAddress();
        electoralAuthority = _authority;
    }

    function createElection(
        string calldata ipfsCid, // for retrieval
        bytes32 metadataHash, // for content verification
        uint256 pkx,
        uint256 pky,
        uint256 registrationStartTime,
        uint256 registrationEndTime,
        uint256 startTime,
        uint256 endTime,
        uint256 candidatesCount,
        address registrar
    ) external onlyAuthority returns (uint256 newElectionId) {
        if (bytes(ipfsCid).length == 0) revert MissingCid();
        if (endTime <= block.timestamp) revert VotingEndsInPast();

        newElectionId = electionCount;
        electionCount += 1;


        Election e = new Election(
            newElectionId,
            metadataHash,
            pkx,
            pky,
            registrationStartTime,
            registrationEndTime,
            startTime,
            endTime,
            candidatesCount,
            registrar,
            semaphore
        );

        elections[newElectionId] = address(e);

        emit ElectionCreated(
            newElectionId,
            address(e),
            metadataHash,
            ipfsCid,
            startTime,
            endTime
        );
        // we can get the electionId from the receipt of the election creation transaction
        //  ex : const event = receipt.logs[0];
        return newElectionId; // can be used by another contract
    }

    function getElectionAddress(
        uint256 electionId
    ) external view returns (address) {
        return elections[electionId];
    }
}
