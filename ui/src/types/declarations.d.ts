// WebGPU ambient type declarations for VizDL native browser rendering

interface Navigator {
  gpu?: GPU;
}

interface GPU {
  requestAdapter(options?: GPURequestAdapterOptions): Promise<GPUAdapter | null>;
  getPreferredCanvasFormat(): string;
}

interface GPURequestAdapterOptions {
  powerPreference?: 'low-power' | 'high-performance';
  forceFallbackAdapter?: boolean;
}

interface GPUAdapter {
  requestDevice(descriptor?: any): Promise<GPUDevice>;
}

interface GPUDevice {
  queue: GPUQueue;
  createShaderModule(descriptor: any): any;
  createRenderPipeline(descriptor: any): any;
  createPipelineLayout(descriptor: any): any;
  createBindGroupLayout(descriptor: any): any;
  createBindGroup(descriptor: any): any;
  createBuffer(descriptor: any): any;
  createTexture(descriptor: any): any;
  createCommandEncoder(): GPUCommandEncoder;
  destroy(): void;
}

interface GPUQueue {
  writeBuffer(buffer: any, bufferOffset: number, data: BufferSource, dataOffset?: number, size?: number): void;
  submit(commandBuffers: any[]): void;
}

interface GPUCommandEncoder {
  beginRenderPass(descriptor: any): GPURenderPassEncoder;
  finish(): any;
}

interface GPURenderPassEncoder {
  setPipeline(pipeline: any): void;
  setBindGroup(index: number, bindGroup: any): void;
  setVertexBuffer(slot: number, buffer: any, offset?: number, size?: number): void;
  setIndexBuffer(buffer: any, indexFormat: string, offset?: number, size?: number): void;
  drawIndexed(indexCount: number, instanceCount?: number, firstIndex?: number, baseVertex?: number, firstInstance?: number): void;
  end(): void;
}

declare const GPUBufferUsage: {
  MAP_READ: number;
  MAP_WRITE: number;
  COPY_SRC: number;
  COPY_DST: number;
  INDEX: number;
  VERTEX: number;
  UNIFORM: number;
  STORAGE: number;
  INDIRECT: number;
  QUERY_RESOLVE: number;
};

declare const GPUTextureUsage: {
  COPY_SRC: number;
  COPY_DST: number;
  TEXTURE_BINDING: number;
  STORAGE_BINDING: number;
  RENDER_ATTACHMENT: number;
};

declare const GPUShaderStage: {
  VERTEX: number;
  FRAGMENT: number;
  COMPUTE: number;
};
