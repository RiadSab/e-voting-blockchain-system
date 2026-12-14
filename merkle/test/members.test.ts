import assert from "node:assert/strict"
import type { AddressInfo } from "node:net"
import { test } from "node:test"
import { Group } from "@semaphore-protocol/group"
import { Log } from "ethers"
import { iface, provider } from "../src/config"
import { MerkleController } from "../src/controller"
import { MerkleService } from "../src/service"

const address = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0"
const service = new MerkleService()

function chainReturns(members: bigint[], root: bigint) {
  const logs = members.map((member, i) => {
    const event = iface.encodeEventLog(iface.getEvent("MemberAdded")!, [0, i, member, root])
    return new Log({ ...event, blockNumber: i, index: 0, address, blockHash: "0x", transactionHash: "0x", transactionIndex: 0, removed: false }, provider)
  })
  // Reversed on purpose: the service must restore insertion order.
  provider.getLogs = async () => [...logs].reverse()
}

test("returns members in insertion order with their root", async () => {
  const members = [101n, 102n, 103n]
  const root = new Group(members).root
  chainReturns(members, root)
  assert.deepEqual(await service.getMembers(address, "0"), {
    root: root.toString(),
    members: ["101", "102", "103"]
  })
})

test("rejects a list that does not match the chain root", async () => {
  chainReturns([101n, 102n], 1n)
  await assert.rejects(service.getMembers(address, "0"), /root mismatch/)
})

test("has no single-voter lookup or snapshot route", async (t) => {
  const server = new MerkleController(service).getApp().listen(0)
  t.after(() => server.close())
  const { port } = server.address() as AddressInfo
  for (const route of ["merkle-proof", "snapshot"]) {
    const response = await fetch(`http://127.0.0.1:${port}/internal/groups/${route}`, { method: "POST" })
    assert.equal(response.status, 404)
  }
})

test("rejects group identifiers outside uint256 before querying the chain", async (t) => {
  const server = new MerkleController(service).getApp().listen(0)
  t.after(() => server.close())
  const { port } = server.address() as AddressInfo
  const response = await fetch(`http://127.0.0.1:${port}/api/groups/${address}/${1n << 256n}/members`)
  assert.equal(response.status, 400)
})
