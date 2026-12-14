import express, { Express } from "express"
import { MerkleService } from "./service"

const UINT256_MAX = (1n << 256n) - 1n

export class MerkleController {
  private app: Express
  private service: MerkleService

  constructor(service: MerkleService) {
    this.app = express()
    this.service = service

    this.registerRoutes()
  }

  public getApp(): Express {
    return this.app
  }

  private registerRoutes() {
    // Public data: the browser takes the whole list, so nobody learns which voter is asking.
    this.app.get("/api/groups/:semaphoreAddress/:groupId/members", async (req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*")
      const { semaphoreAddress, groupId } = req.params
      if (!/^0x[0-9a-fA-F]{40}$/.test(semaphoreAddress) || !/^\d{1,78}$/.test(groupId) || BigInt(groupId) > UINT256_MAX) {
        return res.status(400).json({ error: "Invalid group" })
      }
      try {
        return res.json(await this.service.getMembers(semaphoreAddress, groupId))
      } catch (err) {
        console.error("Reading members failed:", err instanceof Error ? err.message : String(err))
        return res.status(502).json({ error: "Members could not be read from the chain" })
      }
    })
  }
}
