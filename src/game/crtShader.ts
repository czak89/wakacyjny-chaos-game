export interface CrtShaderUniformConfig {
  /** Barrel distortion strength (0 = flat, ~0.085 = authentic subtle arcade CRT curve). */
  barrelK: number;
  /** Scanline darkness depth (0 = none, ~0.20 = crisp visible scanlines without muddying colors). */
  scanlineIntensity: number;
  /** Subtle corner RGB convergence offset. */
  chromaOffset: number;
  /** Subtle glass corner vignette intensity. */
  vignetteStrength: number;
}

export const DEFAULT_CRT_CONFIG: CrtShaderUniformConfig = {
  barrelK: 0.085,
  scanlineIntensity: 0.2,
  chromaOffset: 0.0014,
  vignetteStrength: 0.26,
};

/**
 * Pure reference implementation of the CRT barrel distortion math used in the GLSL shader.
 * Exported for deterministic unit testing.
 */
export function computeBarrelDistortionUv(
  u: number,
  v: number,
  k: number,
): { u: number; v: number } {
  const cx = u * 2 - 1;
  const cy = v * 2 - 1;
  const r2 = cx * cx + cy * cy;
  const scale = 1 + k * r2;
  return {
    u: cx * scale * 0.5 + 0.5,
    v: cy * scale * 0.5 + 0.5,
  };
}

const VERTEX_SHADER_SRC = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;

uniform sampler2D u_texture;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_crtEnabled;
uniform float u_barrelK;
uniform float u_scanlineIntensity;
uniform float u_chromaOffset;
uniform float u_vignetteStrength;

varying vec2 v_uv;

vec2 barrelDistort(vec2 uv, float k) {
  vec2 centered = uv * 2.0 - 1.0;
  float r2 = dot(centered, centered);
  centered *= 1.0 + k * r2;
  return centered * 0.5 + 0.5;
}

void main() {
  if (u_crtEnabled < 0.5) {
    gl_FragColor = texture2D(u_texture, v_uv);
    return;
  }

  vec2 uv = barrelDistort(v_uv, u_barrelK);

  // Dark arcade cabinet bezel outside curved CRT glass tube
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.025, 0.055, 0.085, 1.0);
    return;
  }

  vec2 centered = uv * 2.0 - 1.0;
  float r2 = dot(centered, centered);

  // Subtle corner chromatic convergence (authentic arcade phosphor mask feel, sharp center)
  vec2 chromaShift = centered * (u_chromaOffset * r2);
  float r = texture2D(u_texture, clamp(uv + chromaShift, 0.001, 0.999)).r;
  float g = texture2D(u_texture, uv).g;
  float b = texture2D(u_texture, clamp(uv - chromaShift, 0.001, 0.999)).b;
  vec3 color = vec3(r, g, b);

  // Crisp arcade horizontal scanlines (~240-300 CRT raster lines feel)
  float scanPhase = uv.y * min(u_resolution.y * 0.52, 460.0) * 3.14159265;
  float scanWave = 0.5 + 0.5 * sin(scanPhase * 2.0);
  float scanFactor = 1.0 - u_scanlineIntensity * (1.0 - scanWave);

  // Subtle RGB aperture grille micro-shimmer
  float grille = 1.0 - 0.035 * (0.5 + 0.5 * sin(uv.x * u_resolution.x * 1.5));

  // Gentle rolling CRT refresh band
  float hum = 1.0 + 0.018 * sin(uv.y * 12.0 - u_time * 3.2);

  // Warm brightness compensation so sunny Baltic colors stay vivid under scanlines
  color *= scanFactor * grille * hum * 1.09;

  // Curved glass corner vignette + subtle inner bezel rim shadow
  float edgeX = smoothstep(0.0, 0.024, uv.x) * smoothstep(0.0, 0.024, 1.0 - uv.x);
  float edgeY = smoothstep(0.0, 0.028, uv.y) * smoothstep(0.0, 0.028, 1.0 - uv.y);
  float bezelMask = edgeX * edgeY;
  float vignette = 1.0 - u_vignetteStrength * clamp(r2 * 0.55, 0.0, 1.0);

  color *= vignette * (0.28 + 0.72 * bezelMask);

  // Tiny curved CRT glass highlight along upper-left curve
  float glassSheen = smoothstep(0.55, 0.95, 1.0 - length(centered - vec2(-0.55, -0.65))) * 0.04;
  color += vec3(0.75, 0.92, 1.0) * glassSheen * bezelMask;

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export class CrtCanvasPresenter {
  private displayCanvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private fallback2d: CanvasRenderingContext2D | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private vertexBuffer: WebGLBuffer | null = null;
  private isSoftwareGl = false;

  private uResolution: WebGLUniformLocation | null = null;
  private uTime: WebGLUniformLocation | null = null;
  private uCrtEnabled: WebGLUniformLocation | null = null;
  private uBarrelK: WebGLUniformLocation | null = null;
  private uScanlineIntensity: WebGLUniformLocation | null = null;
  private uChromaOffset: WebGLUniformLocation | null = null;
  private uVignetteStrength: WebGLUniformLocation | null = null;

  constructor(displayCanvas: HTMLCanvasElement) {
    this.displayCanvas = displayCanvas;
    this.initWebGl();
  }

  public isWebGlActive(): boolean {
    return this.gl !== null && this.program !== null && this.texture !== null;
  }

  public isSoftwareRenderer(): boolean {
    return this.isSoftwareGl;
  }

  private initWebGl(): void {
    try {
      const gl =
        (this.displayCanvas.getContext('webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: true,
        }) as WebGLRenderingContext | null) ||
        (this.displayCanvas.getContext('experimental-webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: true,
        }) as WebGLRenderingContext | null);

      if (!gl) {
        this.fallback2d = this.displayCanvas.getContext('2d');
        return;
      }

      // Detect software WebGL (SwiftShader / llvmpipe) to cap DPR cleanly
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererName = debugExt
        ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) || '')
        : String(gl.getParameter(gl.RENDERER) || '');
      this.isSoftwareGl = /SwiftShader|llvmpipe|Software|Mesa/i.test(rendererName);

      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        this.fallback2d = this.displayCanvas.getContext('2d');
        return;
      }

      const program = gl.createProgram();
      if (!program) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        this.fallback2d = this.displayCanvas.getContext('2d');
        return;
      }

      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        this.fallback2d = this.displayCanvas.getContext('2d');
        return;
      }

      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW,
      );

      const posLoc = gl.getAttribLocation(program, 'a_position');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      gl.useProgram(program);
      this.uResolution = gl.getUniformLocation(program, 'u_resolution');
      this.uTime = gl.getUniformLocation(program, 'u_time');
      this.uCrtEnabled = gl.getUniformLocation(program, 'u_crtEnabled');
      this.uBarrelK = gl.getUniformLocation(program, 'u_barrelK');
      this.uScanlineIntensity = gl.getUniformLocation(program, 'u_scanlineIntensity');
      this.uChromaOffset = gl.getUniformLocation(program, 'u_chromaOffset');
      this.uVignetteStrength = gl.getUniformLocation(program, 'u_vignetteStrength');

      this.gl = gl;
      this.program = program;
      this.texture = texture;
      this.vertexBuffer = buffer;
    } catch {
      this.gl = null;
      this.fallback2d = this.displayCanvas.getContext('2d');
    }
  }

  public resize(width: number, height: number): void {
    this.displayCanvas.width = width;
    this.displayCanvas.height = height;
    if (this.gl) {
      this.gl.viewport(0, 0, width, height);
    }
  }

  public present(
    sourceCanvas: HTMLCanvasElement,
    timeSeconds: number,
    crtEnabled: boolean,
    config: CrtShaderUniformConfig = DEFAULT_CRT_CONFIG,
  ): void {
    if (this.gl && this.program && this.texture) {
      const gl = this.gl;
      gl.viewport(0, 0, this.displayCanvas.width, this.displayCanvas.height);
      gl.useProgram(this.program);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        sourceCanvas,
      );

      gl.uniform2f(this.uResolution, this.displayCanvas.width, this.displayCanvas.height);
      gl.uniform1f(this.uTime, timeSeconds);
      gl.uniform1f(this.uCrtEnabled, crtEnabled ? 1.0 : 0.0);
      gl.uniform1f(this.uBarrelK, config.barrelK);
      gl.uniform1f(this.uScanlineIntensity, config.scanlineIntensity);
      gl.uniform1f(this.uChromaOffset, config.chromaOffset);
      gl.uniform1f(this.uVignetteStrength, config.vignetteStrength);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return;
    }

    if (this.fallback2d) {
      this.fallback2d.imageSmoothingEnabled = false;
      this.fallback2d.drawImage(
        sourceCanvas,
        0,
        0,
        this.displayCanvas.width,
        this.displayCanvas.height,
      );
    }
  }

  public destroy(): void {
    if (this.gl) {
      if (this.texture) this.gl.deleteTexture(this.texture);
      if (this.vertexBuffer) this.gl.deleteBuffer(this.vertexBuffer);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.vertexBuffer = null;
    this.fallback2d = null;
  }
}
