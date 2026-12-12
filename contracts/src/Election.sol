// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ISemaphore} from "@semaphore/contracts/interfaces/ISemaphore.sol";
import {CpProof, Point, SigmaVerifier, SlotProof} from "./SigmaVerifier.sol";

/// @notice One election. Dates, key and candidates never change after deployment.
/// Anyone may submit a ballot or the tally: the proofs are the permission.
contract Election is ReentrancyGuard {
    using SigmaVerifier for Point;

    enum Phase {
        Upcoming,
        Registration,
        Pending,
        Voting,
        Tallying,
        Published
    }

    uint256 public constant MAX_CANDIDATES = 32;

    uint256 public immutable electionId;
    bytes32 public immutable metadataHash;
    uint256 public immutable publicKeyX;
    uint256 public immutable publicKeyY;
    uint256 public immutable registrationStartTime;
    uint256 public immutable registrationEndTime;
    uint256 public immutable votingStartTime;
    uint256 public immutable votingEndTime;
    uint256 public immutable candidatesCount;
    address public immutable registrar;
    address public immutable semaphore;
    uint256 public immutable semaphoreGroupId;

    // Encrypted running total per candidate: c1x, c1y, c2x, c2y. Zero is the empty sum.
    mapping(uint256 candidate => uint256[4]) private _aggregate;
    uint256 public ballotCount;
    uint256[] private _finalTally;
    string public tallyCid;
    bytes32 public tallyBundleHash;
    uint256 public tallyPublishedAt;

    event VoterRegistered(uint256 indexed identityCommitment);
    event VoteSubmitted(uint256 indexed nullifier, uint256[] c1x, uint256[] c1y, uint256[] c2x, uint256[] c2y, uint256 timestamp);
    event TallyPublished(uint256[] tallies, string bundleCid, bytes32 bundleHash);

    error InvalidSchedule();
    error InvalidCandidateCount();
    error InvalidPublicKey();
    error ZeroAddress();
    error NotRegistrar();
    error RegistrationClosed();
    error VotingClosed();
    error VotingNotOver();
    error BadArrayLengths();
    error BadScope();
    error BadMessage();
    error InvalidBallotProof(uint256 slot);
    error InvalidSumProof();
    error InvalidDecryptionProof(uint256 candidate);
    error WrongTally(uint256 candidate);
    error TallyAlreadyPublished();

    constructor(
        uint256 _electionId,
        bytes32 _metadataHash,
        uint256 _publicKeyX,
        uint256 _publicKeyY,
        uint256 _registrationStartTime,
        uint256 _registrationEndTime,
        uint256 _votingStartTime,
        uint256 _votingEndTime,
        uint256 _candidatesCount,
        address _registrar,
        address _semaphore
    ) {
        if (
            !(_registrationStartTime < _registrationEndTime && _registrationEndTime <= _votingStartTime
                    && _votingStartTime < _votingEndTime)
        ) revert InvalidSchedule();
        if (_candidatesCount < 2 || _candidatesCount > MAX_CANDIDATES) revert InvalidCandidateCount();
        if (!SigmaVerifier.isValidKey(_publicKeyX, _publicKeyY)) revert InvalidPublicKey();
        if (_registrar == address(0) || _semaphore == address(0)) revert ZeroAddress();

        electionId = _electionId;
        metadataHash = _metadataHash;
        publicKeyX = _publicKeyX;
        publicKeyY = _publicKeyY;
        registrationStartTime = _registrationStartTime;
        registrationEndTime = _registrationEndTime;
        votingStartTime = _votingStartTime;
        votingEndTime = _votingEndTime;
        candidatesCount = _candidatesCount;
        registrar = _registrar;
        semaphore = _semaphore;
        semaphoreGroupId = ISemaphore(_semaphore).createGroup(address(this));
    }

    function registerVoter(uint256 identityCommitment) external {
        _checkRegistration();
        ISemaphore(semaphore).addMember(semaphoreGroupId, identityCommitment);
        emit VoterRegistered(identityCommitment);
    }

    function registerVoters(uint256[] calldata identityCommitments) external {
        _checkRegistration();
        ISemaphore(semaphore).addMembers(semaphoreGroupId, identityCommitments);
        for (uint256 i; i < identityCommitments.length; i++) {
            emit VoterRegistered(identityCommitments[i]);
        }
    }

    /// @notice Accepts a ballot only if each slot holds 0 or 1, the slots add up to 1,
    /// and the Semaphore proof shows a registered voter who has not voted yet.
    function submitVote(
        uint256[] calldata c1x,
        uint256[] calldata c1y,
        uint256[] calldata c2x,
        uint256[] calldata c2y,
        SlotProof[] calldata slotProofs,
        CpProof calldata sumProof,
        ISemaphore.SemaphoreProof calldata semaphoreProof
    ) external nonReentrant {
        if (block.timestamp < votingStartTime || block.timestamp > votingEndTime) revert VotingClosed();
        uint256 n = candidatesCount;
        if (c1x.length != n || c1y.length != n || c2x.length != n || c2y.length != n || slotProofs.length != n) {
            revert BadArrayLengths();
        }
        if (semaphoreProof.scope != electionId) revert BadScope();
        // Binds the proof to these exact ciphertexts, so a relayer cannot swap the ballot.
        if (semaphoreProof.message != uint256(keccak256(abi.encode(electionId, c1x, c1y, c2x, c2y))) >> 8) {
            revert BadMessage();
        }

        bytes memory ctx = _context();
        Point memory pk = Point(publicKeyX, publicKeyY);
        Point memory sum1;
        Point memory sum2;
        for (uint256 i; i < n; i++) {
            Point memory c1 = Point(c1x[i], c1y[i]);
            Point memory c2 = Point(c2x[i], c2y[i]);
            if (!SigmaVerifier.verifySlot(ctx, i, pk, c1, c2, slotProofs[i])) revert InvalidBallotProof(i);
            sum1 = sum1.add(c1);
            sum2 = sum2.add(c2);
        }
        if (!SigmaVerifier.verifySum(ctx, pk, sum1, sum2, sumProof)) revert InvalidSumProof();

        ISemaphore(semaphore).validateProof(semaphoreGroupId, semaphoreProof);

        for (uint256 i; i < n; i++) {
            uint256[4] storage total = _aggregate[i];
            Point memory c1 = Point(total[0], total[1]).add(Point(c1x[i], c1y[i]));
            Point memory c2 = Point(total[2], total[3]).add(Point(c2x[i], c2y[i]));
            _aggregate[i] = [c1.x, c1.y, c2.x, c2.y];
        }
        ballotCount++;
        emit VoteSubmitted(semaphoreProof.nullifier, c1x, c1y, c2x, c2y, block.timestamp);
    }

    /// @notice Only the holder of the election secret key can produce proofs that pass.
    /// @param shares sk·c1 of each candidate's total.
    function publishTally(
        uint256[] calldata tallies,
        uint256[2][] calldata shares,
        CpProof[] calldata decryptionProofs,
        string calldata bundleCid,
        bytes32 bundleHash
    ) external nonReentrant {
        if (block.timestamp <= votingEndTime) revert VotingNotOver();
        if (tallyPublishedAt != 0) revert TallyAlreadyPublished();
        uint256 n = candidatesCount;
        if (tallies.length != n || shares.length != n || decryptionProofs.length != n) revert BadArrayLengths();

        bytes memory ctx = _context();
        Point memory pk = Point(publicKeyX, publicKeyY);
        uint256 total;
        for (uint256 i; i < n; i++) {
            uint256[4] storage sum = _aggregate[i];
            Point memory c1 = Point(sum[0], sum[1]);
            Point memory c2 = Point(sum[2], sum[3]);
            Point memory share = Point(shares[i][0], shares[i][1]);
            if (!SigmaVerifier.verifyDecryption(ctx, i, pk, c1, c2, share, decryptionProofs[i])) {
                revert InvalidDecryptionProof(i);
            }
            // The bound also stops t and t + r from naming the same point.
            if (tallies[i] > ballotCount || !SigmaVerifier.generator().mul(tallies[i]).equals(c2.sub(share))) {
                revert WrongTally(i);
            }
            total += tallies[i];
        }
        // Each ballot adds exactly 1, so the counts must add up to the ballots.
        if (total != ballotCount) revert WrongTally(n);

        _finalTally = tallies;
        tallyCid = bundleCid;
        tallyBundleHash = bundleHash;
        tallyPublishedAt = block.timestamp;
        emit TallyPublished(tallies, bundleCid, bundleHash);
    }

    function getAggregate()
        external
        view
        returns (uint256[] memory c1x, uint256[] memory c1y, uint256[] memory c2x, uint256[] memory c2y)
    {
        uint256 n = candidatesCount;
        (c1x, c1y, c2x, c2y) = (new uint256[](n), new uint256[](n), new uint256[](n), new uint256[](n));
        for (uint256 i; i < n; i++) {
            (c1x[i], c1y[i], c2x[i], c2y[i]) = (_aggregate[i][0], _aggregate[i][1], _aggregate[i][2], _aggregate[i][3]);
        }
    }

    /// @notice Empty until the tally is published.
    function getFinalTally() external view returns (uint256[] memory) {
        return _finalTally;
    }

    function phase() external view returns (Phase) {
        if (tallyPublishedAt != 0) return Phase.Published;
        if (block.timestamp < registrationStartTime) return Phase.Upcoming;
        if (block.timestamp <= registrationEndTime) return Phase.Registration;
        if (block.timestamp < votingStartTime) return Phase.Pending;
        if (block.timestamp <= votingEndTime) return Phase.Voting;
        return Phase.Tallying;
    }

    function _checkRegistration() private view {
        if (msg.sender != registrar) revert NotRegistrar();
        if (block.timestamp < registrationStartTime || block.timestamp > registrationEndTime) {
            revert RegistrationClosed();
        }
    }

    function _context() private view returns (bytes memory) {
        return SigmaVerifier.context(block.chainid, address(this), electionId);
    }
}
