/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  JSONRPC2Request,
  JSONRPC2Response,
  RPC2ConnectionStateType,
  RPC2ConnectionOptions,
  RPC2CallOptions,
} from "./types";
import { RPC2ConnectionState } from "./types";

export class RPC2Client {
  private _ws: WebSocket | null = null;
  private connectionState: RPC2ConnectionStateType = RPC2ConnectionState.DISCONNECTED;
  private requestId = 0;
  private pendingRequests = new Map<string | number, {
    resolve: (value: any) => void;
    reject: (reason?: any) => void;
    timeout?: ReturnType<typeof setTimeout>;
  }>();
  private reconnectAttempts = 0;
  private reconnectTimeout?: ReturnType<typeof setTimeout>;
  private heartbeatInterval?: ReturnType<typeof setInterval>;
  private readonly baseUrl: string;
  private readonly options: Required<RPC2ConnectionOptions>;
  constructor(baseUrl = "/api/rpc2", options: RPC2ConnectionOptions = {}) {
    this.baseUrl = baseUrl;
    this.options = {
      autoConnect: true,
      autoReconnect: true,
      reconnectInterval: 3000,
      maxReconnectAttempts: 5,
      requestTimeout: 30000,
      enableHeartbeat: true,
      heartbeatInterval: 15000,
      headers: { "Content-Type": "application/json" },
      ...options,
    };
    if (this.options.autoConnect) this.autoConnect();
  }
  get state(): RPC2ConnectionStateType {
    return this.connectionState;
  }
  get ws(): WebSocket | null {
    return this._ws;
  }
  async connect(): Promise<void> {
    if (this.connectionState === RPC2ConnectionState.CONNECTED ||
        this.connectionState === RPC2ConnectionState.CONNECTING) {
      return;
    }
    this.connectionState = RPC2ConnectionState.CONNECTING;
    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}${this.baseUrl}`);
      this._ws = ws;
      this.setupWebSocketHandlers();
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timeout);
          ws.removeEventListener("open", onOpen);
          ws.removeEventListener("error", onErr);
        };
        const onOpen = () => { cleanup(); resolve(); };
        const onErr = () => { cleanup(); reject(new Error("WebSocket connection failed")); };
        const timeout = setTimeout(() => { cleanup(); reject(new Error("WebSocket connection timeout")); }, 10000);
        ws.addEventListener("open", onOpen, { once: true });
        ws.addEventListener("error", onErr, { once: true });
      });
    } catch (error) {
      this.connectionState = RPC2ConnectionState.ERROR;
      throw error;
    }
  }
  private autoConnect(): void {
    if (this.connectionState !== RPC2ConnectionState.DISCONNECTED) return;
    this.connect().catch((error) => {
      console.warn("RPC2 auto-connect failed:", error.message);
    });
  }
  disconnect(): void {
    this.options.autoReconnect = false;
    if (this.reconnectTimeout) { clearTimeout(this.reconnectTimeout); this.reconnectTimeout = undefined; }
    this.stopHeartbeat();
    if (this._ws) { this._ws.close(); this._ws = null; }
    this.connectionState = RPC2ConnectionState.DISCONNECTED;
    for (const [, pending] of this.pendingRequests) {
      if (pending.timeout) clearTimeout(pending.timeout);
      pending.reject(new Error("Connection closed"));
    }
    this.pendingRequests.clear();
  }
  async callViaWebSocket<TParams = any, TResult = any>(
    method: string,
    params?: TParams,
    options: RPC2CallOptions = {},
  ): Promise<TResult> {
    if (this.connectionState !== RPC2ConnectionState.CONNECTED) {
      throw new Error("WebSocket not connected");
    }
    const request: JSONRPC2Request<TParams> = {
      jsonrpc: "2.0",
      method,
      params,
      id: options.notification ? undefined : ++this.requestId,
    };
    if (options.notification) {
      this.sendMessage(request);
      return undefined as TResult;
    }
    return new Promise<TResult>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(request.id!);
        reject(new Error(`Request timeout: ${method}`));
      }, options.timeout || this.options.requestTimeout);
      this.pendingRequests.set(request.id!, { resolve, reject, timeout });
      this.sendMessage(request);
    });
  }
  async callViaHTTP<TParams = any, TResult = any>(
    method: string,
    params?: TParams,
    options: RPC2CallOptions = {},
  ): Promise<TResult> {
    const request: JSONRPC2Request<TParams> = {
      jsonrpc: "2.0",
      method,
      params,
      id: options.notification ? undefined : ++this.requestId,
    };
    try {
      const response = await fetch(this.baseUrl, {
        method: "POST",
        headers: this.options.headers,
        body: JSON.stringify(request),
        signal: options.timeout ? AbortSignal.timeout(options.timeout) : undefined,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      if (options.notification) return undefined as TResult;
      const jsonResponse: JSONRPC2Response<TResult> = await response.json();
      if ("error" in jsonResponse) {
        throw new Error(`RPC Error ${jsonResponse.error.code}: ${jsonResponse.error.message}`);
      }
      return jsonResponse.result;
    } catch (error) {
      if (error instanceof Error) throw error;
      throw new Error(`Request failed: ${method}`);
    }
  }
  async call<TParams = any, TResult = any>(
    method: string,
    params?: TParams,
    options: RPC2CallOptions = {},
  ): Promise<TResult> {
    if (this.options.autoConnect && this.connectionState === RPC2ConnectionState.DISCONNECTED) {
      this.autoConnect();
    }
    if (this.connectionState === RPC2ConnectionState.CONNECTED) {
      try {
        return await this.callViaWebSocket(method, params, options);
      } catch {
        return this.callViaHTTP(method, params, options);
      }
    }
    return this.callViaHTTP(method, params, options);
  }
  private setupWebSocketHandlers(): void {
    if (!this._ws) return;
    this._ws.onopen = () => {
      this.connectionState = RPC2ConnectionState.CONNECTED;
      this.reconnectAttempts = 0;
      this.startHeartbeat();
    };
    this._ws.onmessage = (event) => {
      try {
        const data: JSONRPC2Response = JSON.parse(event.data);
        if (!data.id) return;
        const pending = this.pendingRequests.get(data.id);
        if (!pending) return;
        this.pendingRequests.delete(data.id);
        if (pending.timeout) clearTimeout(pending.timeout);
        if ("error" in data) pending.reject(new Error(`RPC Error ${data.error.code}: ${data.error.message}`));
        else pending.resolve(data.result);
      } catch (error) {
        console.error("Failed to parse WebSocket message:", error);
      }
    };
    this._ws.onclose = () => {
      this.connectionState = RPC2ConnectionState.DISCONNECTED;
      this.stopHeartbeat();
      if (this.options.autoReconnect && this.reconnectAttempts < this.options.maxReconnectAttempts) {
        this.reconnectAttempts++;
        this.connectionState = RPC2ConnectionState.RECONNECTING;
        this.reconnectTimeout = setTimeout(() => { this.connect().catch(() => {}); }, this.options.reconnectInterval);
      }
    };
    this._ws.onerror = (error) => {
      console.error("WebSocket error:", error);
    };
  }
  private sendMessage(message: JSONRPC2Request): void {
    if (!this._ws || this._ws.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket not connected");
    }
    this._ws.send(JSON.stringify(message));
  }
  private startHeartbeat(): void {
    if (!this.options.enableHeartbeat) return;
    this.stopHeartbeat();
    this.heartbeatInterval = setInterval(() => {
      if (this._ws && this._ws.readyState === WebSocket.OPEN) {
        try {
          this._ws.send(JSON.stringify({ jsonrpc: "2.0", method: "rpc.ping", params: { timestamp: Date.now() } }));
        } catch (error) {
          console.warn("Failed to send heartbeat:", error);
        }
      }
    }, this.options.heartbeatInterval);
  }
  private stopHeartbeat(): void {
    if (this.heartbeatInterval) { clearInterval(this.heartbeatInterval); this.heartbeatInterval = undefined; }
  }
  reconnect(): void {
    this.disconnect();
    this.options.autoReconnect = true;
    this.reconnectAttempts = 0;
    this.connect().catch((error) => { console.warn("RPC2 reconnect failed:", error.message); });
  }
}
