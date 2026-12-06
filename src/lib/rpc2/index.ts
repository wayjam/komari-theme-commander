export { RPC2Client } from "./client";
export { RPC2ConnectionState } from "./types";
export type {
  JSONRPC2Request,
  JSONRPC2Response,
  JSONRPC2SuccessResponse,
  JSONRPC2ErrorResponse,
  JSONRPC2Error,
  RPC2ConnectionStateType,
  RPC2ConnectionOptions,
  RPC2CallOptions,
  RPC2NodeData,
  RPC2NodeStatus,
  RPC2StatusRecord,
  RPC2PingRecord,
  RPC2PingTask,
  RPC2BasicInfo,
  RPC2PingStat,
} from "./types";
import { RPC2Client } from "./client";

export const rpc2Client = new RPC2Client("/api/rpc2");
