import { Group } from "@semaphore-protocol/group"
import { Snapshot } from "./merkleDto"
import { SnapshotRepository } from "./repository"
import { provider } from "./config"
import { iface } from "./config"
import { CONFIG } from "./config"

type CachedTree = {
  group: Group
  snapshot: Snapshot
  indexByCommitment: Map<string, number>
}

export type CreateSnapshotParams = {
  semaphoreAddress: string
  groupId: string
  depth: number
  fromBlock: number
  toBlock: number
}

export type CreateSnapshotResult = {
  snapshotId: string
  rootHash: string
  membersCount: number
}

export type MerkleProofResult = {
  depth: number
  root: string
  leafIndex: number
  siblings: string[]
  pathIndices: number[]
}

export class MerkleService {
  private repo: SnapshotRepository
  private cachedTree = new Map<string, CachedTree>()

  constructor(repo: SnapshotRepository) {
    this.repo = repo
  }

  private getCacheKey(addr: string, gid: string) {
    return `${addr.toLowerCase()}:${gid}`
  }

  async createSnapshot(params: CreateSnapshotParams): Promise<CreateSnapshotResult> {
    const { semaphoreAddress, groupId, depth, fromBlock, toBlock } = params

    const { members, root, group, indexByCommitment } = await this.readGroup(
      semaphoreAddress,
      groupId,
      fromBlock,
      toBlock
    )

    const snapshot: Snapshot = {
      chainId: CONFIG.CHAIN_ID,
      semaphoreAddress,
      groupId,
      depth,
      snapshotBlock: toBlock,
      root,
      members
    }

    await this.repo.saveSnapshot(snapshot)
    this.cachedTree.set(this.getCacheKey(semaphoreAddress, groupId), {
      group,
      snapshot,
      indexByCommitment
    })

    return {
      snapshotId: `${snapshot.chainId}:${semaphoreAddress.toLowerCase()}:${groupId}:${toBlock}`,
      rootHash: root,
      membersCount: members.length
    }
  }

  async getMembers(semaphoreAddress: string, groupId: string) {
    const { members, root } = await this.readGroup(semaphoreAddress, groupId, 0, "latest")
    return { root, members }
  }

  // Members in insertion order, checked against the root the chain emitted.
  private async readGroup(
    semaphoreAddress: string,
    groupId: string,
    fromBlock: number,
    toBlock: number | "latest"
  ) {
    const logs = await provider.getLogs({
      address: semaphoreAddress,
      topics: iface.encodeFilterTopics("MemberAdded", [groupId]),
      fromBlock,
      toBlock
    })
    logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)

    const events = logs.map((log) => iface.parseLog(log)!.args)
    const members = events.map((args) => BigInt(args.identityCommitment).toString())
    const { group, indexByCommitment } = this.buildGroupFromMembers(members)
    const root = group.root.toString()

    const last = events.at(-1)
    if (last && BigInt(last.merkleTreeRoot).toString() !== root) {
      const error = new Error("Merkle root mismatch between computed group and on-chain root.")
      ;(error as any).details = { computedRoot: root, chainRoot: String(last.merkleTreeRoot), membersCount: members.length }
      throw error
    }
    return { members, root, group, indexByCommitment }
  }

  async getMerkleProof(
    semaphoreAddress: string,
    groupId: string,
    identityCommitment: string
  ): Promise<MerkleProofResult> {
    const normalizedCommitment = BigInt(identityCommitment).toString()
    const key = this.getCacheKey(semaphoreAddress, groupId)
    let cached = this.cachedTree.get(key)

    if (!cached) {
      const snap = await this.repo.loadSnapshot(semaphoreAddress, groupId)
      if (!snap) throw new Error("Snapshot not found")

      const built = this.buildGroupFromMembers(snap.members)
      cached = { ...built, snapshot: snap }
      this.cachedTree.set(key, cached)
    }

    const idx = cached.indexByCommitment.get(normalizedCommitment)
    if (idx === undefined) throw new Error("Commitment not found")

    const mp = (cached.group as any).generateMerkleProof(idx)
    const siblings: bigint[] | undefined = mp?.siblings
    if (!siblings) throw new Error("Merkle proof generation failed")

    const pathIndices = this.getPathIndicesFromLeafIndex(idx, cached.snapshot.depth)

    return {
      depth: cached.snapshot.depth,
      root: cached.group.root.toString(),
      leafIndex: idx,
      siblings: siblings.map((s) => BigInt(s).toString()),
      pathIndices
    }
  }

  private buildGroupFromMembers(members: string[]) {
    const normalizedMembers = members.map((m) => BigInt(m).toString())
    const membersBigInt = normalizedMembers.map((m) => BigInt(m))

    const group = new Group(membersBigInt as any)

    const indexByCommitment = new Map<string, number>()
    normalizedMembers.forEach((m, i) => indexByCommitment.set(m, i))

    return { group, indexByCommitment }
  }

  private getPathIndicesFromLeafIndex(leafIndex: number, depth: number): number[] {
    const indices: number[] = []
    for (let i = 0; i < depth; i++) {
      indices.push((leafIndex >> i) & 1)
    }
    return indices
  }
}
