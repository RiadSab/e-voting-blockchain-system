import { Group } from "@semaphore-protocol/group"
import { Snapshot } from "./merkleDto"
import { SnapshotRepository } from "./repository"
import { provider } from "./config"
import { iface } from "./config"
import { CONFIG } from "./config"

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

export class MerkleService {
  private repo: SnapshotRepository

  constructor(repo: SnapshotRepository) {
    this.repo = repo
  }

  async createSnapshot(params: CreateSnapshotParams): Promise<CreateSnapshotResult> {
    const { semaphoreAddress, groupId, depth, fromBlock, toBlock } = params

    const { members, root } = await this.readGroup(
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
    const group = this.buildGroup(members)
    const root = group.root.toString()

    const last = events.at(-1)
    if (last && BigInt(last.merkleTreeRoot).toString() !== root) {
      const error = new Error("Merkle root mismatch between computed group and on-chain root.")
      ;(error as any).details = { computedRoot: root, chainRoot: String(last.merkleTreeRoot), membersCount: members.length }
      throw error
    }
    return { members, root }
  }

  private buildGroup(members: string[]) {
    return new Group(members.map(BigInt))
  }
}
