import { CONFIG } from "./config"
import { MerkleController } from "./controller"
import { MerkleService } from "./service"

const controller = new MerkleController(new MerkleService())
controller.getApp().listen(CONFIG.PORT, () => {
  console.log(`Merkle service listening on :${CONFIG.PORT}`)
})
