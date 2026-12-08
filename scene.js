(() => {
  const canvas = document.querySelector("#scene-canvas");
  const message = document.querySelector("#scene-message");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: true });

  function showError(text, error) {
    message.textContent = text;
    message.hidden = false;
    console.error(text, error);
  }

  if (!gl) {
    showError("WebGL2 is unavailable in this browser.", new Error("Could not create a WebGL2 context."));
    window.roomScene = {
      render() {},
      turn() {},
      control() {},
      reset() {},
      setLightingMode() {},
      selectWeapon() {},
      shoot() {},
    };
    return;
  }

  const vertexShaderSource = `#version 300 es
    layout(location = 0) in vec3 aPosition;
    layout(location = 1) in vec3 aNormal;
    layout(location = 2) in vec3 aColor;
    layout(location = 3) in vec2 aTextureCoord;
    layout(location = 4) in float aTextured;
    uniform mat4 uProjection;
    uniform mat4 uView;
    out vec3 vNormal;
    out vec3 vColor;
    out vec3 vWorldPosition;
    out vec2 vTextureCoord;
    out float vTextured;

    void main() {
      gl_Position = uProjection * uView * vec4(aPosition, 1.0);
      vNormal = aNormal;
      vColor = aColor;
      vWorldPosition = aPosition;
      vTextureCoord = aTextureCoord;
      vTextured = aTextured;
    }
  `;

  const fragmentShaderSource = `#version 300 es
    precision highp float;
    in vec3 vNormal;
    in vec3 vColor;
    in vec3 vWorldPosition;
    in vec2 vTextureCoord;
    in float vTextured;
    uniform vec3 uSkyAmbient;
    uniform vec3 uGroundAmbient;
    uniform vec3 uLightPositions[6];
    uniform vec3 uLightColors[6];
    uniform vec3 uCameraPosition;
    uniform int uLightingMode;
    uniform sampler2D uDiffuseTexture;
    uniform sampler2D uDisplacementTexture;
    uniform sampler2D uNormalTexture;
    uniform sampler2D uRoughnessTexture;
    uniform sampler2D uWallDiffuseTexture;
    uniform sampler2D uWallNormalTexture;
    uniform sampler2D uWallArmTexture;
    out vec4 outColor;

    void main() {
      vec3 normal = normalize(vNormal);
      vec3 albedo = vColor;
      float roughness = 1.0;
      float metallic = 0.0;
      if (vTextured > 1.5) {
        vec3 wallAlbedo = texture(uWallDiffuseTexture, vTextureCoord).rgb;
        albedo *= pow(wallAlbedo, vec3(0.72)) * 1.15;
        vec3 arm = texture(uWallArmTexture, vTextureCoord).rgb;
        roughness = arm.g;
        metallic = arm.b;
        vec2 uvDx = dFdx(vTextureCoord);
        vec2 uvDy = dFdy(vTextureCoord);
        float determinant = uvDx.x * uvDy.y - uvDx.y * uvDy.x;
        if (abs(determinant) > 0.00001) {
          vec3 positionDx = dFdx(vWorldPosition);
          vec3 positionDy = dFdy(vWorldPosition);
          vec3 tangentRaw = (positionDx * uvDy.y - positionDy * uvDx.y) / determinant;
          vec3 bitangentRaw = (-positionDx * uvDy.x + positionDy * uvDx.x) / determinant;
          vec3 tangent = normalize(tangentRaw - normal * dot(normal, tangentRaw));
          vec3 bitangent = normalize(cross(normal, tangent));
          if (dot(bitangent, bitangentRaw) < 0.0) bitangent = -bitangent;
          vec3 mappedNormal = texture(uWallNormalTexture, vTextureCoord).rgb * 2.0 - 1.0;
          mappedNormal.xy *= 2.0;
          normal = normalize(
            tangent * mappedNormal.x + bitangent * mappedNormal.y + normal * mappedNormal.z
          );
        }
      } else if (vTextured > 0.5) {
        albedo *= texture(uDiffuseTexture, vTextureCoord).rgb;
        roughness = texture(uRoughnessTexture, vTextureCoord).r;
        vec2 uvDx = dFdx(vTextureCoord);
        vec2 uvDy = dFdy(vTextureCoord);
        float determinant = uvDx.x * uvDy.y - uvDx.y * uvDy.x;
        if (abs(determinant) > 0.00001) {
          vec3 positionDx = dFdx(vWorldPosition);
          vec3 positionDy = dFdy(vWorldPosition);
          vec3 tangentRaw = (positionDx * uvDy.y - positionDy * uvDx.y) / determinant;
          vec3 bitangentRaw = (-positionDx * uvDy.x + positionDy * uvDx.x) / determinant;
          vec3 tangent = normalize(tangentRaw - normal * dot(normal, tangentRaw));
          vec3 bitangent = normalize(cross(normal, tangent));
          if (dot(bitangent, bitangentRaw) < 0.0) bitangent = -bitangent;
          vec3 viewDirection = normalize(uCameraPosition - vWorldPosition);
          vec3 tangentViewDirection = vec3(
            dot(viewDirection, tangent),
            dot(viewDirection, bitangent),
            dot(viewDirection, normal)
          );
          float layerCount = mix(16.0, 6.0, clamp(abs(tangentViewDirection.z), 0.0, 1.0));
          float layerDepth = 1.0 / layerCount;
          vec2 uvStep = tangentViewDirection.xy
            / max(tangentViewDirection.z, 0.25) * 0.025 / layerCount;
          vec2 materialUV = vTextureCoord;
          vec2 previousUV = materialUV;
          float layerPosition = 0.0;
          float sampledHeight = texture(uDisplacementTexture, materialUV).r;
          for (int layerIndex = 0; layerIndex < 16; layerIndex++) {
            if (float(layerIndex) >= layerCount || layerPosition >= sampledHeight) break;
            previousUV = materialUV;
            materialUV -= uvStep;
            layerPosition += layerDepth;
            sampledHeight = texture(uDisplacementTexture, materialUV).r;
          }
          float afterDepth = sampledHeight - layerPosition;
          float beforeDepth = texture(uDisplacementTexture, previousUV).r
            - layerPosition + layerDepth;
          float depthDifference = afterDepth - beforeDepth;
          float safeDepthDifference = abs(depthDifference) > 0.0001
            ? depthDifference
            : (depthDifference < 0.0 ? -0.0001 : 0.0001);
          float interpolation = clamp(
            afterDepth / safeDepthDifference,
            0.0,
            1.0
          );
          materialUV = mix(materialUV, previousUV, interpolation);
          albedo = vColor * texture(uDiffuseTexture, materialUV).rgb;
          float height = texture(uDisplacementTexture, materialUV).r;
          roughness = texture(uRoughnessTexture, materialUV).r;
          vec3 mappedNormal = texture(uNormalTexture, materialUV).rgb * 2.0 - 1.0;
          mappedNormal.xy *= 2.0;
          normal = normalize(
            tangent * mappedNormal.x + bitangent * mappedNormal.y + normal * mappedNormal.z
          );
          float heightDx = dFdx(height);
          float heightDy = dFdy(height);
          vec2 heightGradient = vec2(
            heightDx * uvDy.y - heightDy * uvDx.y,
            -heightDx * uvDy.x + heightDy * uvDx.x
          ) / determinant;
          normal = normalize(normal - 0.07 * (
            tangent * heightGradient.x + bitangent * heightGradient.y
          ));
        }
      }
      float hemisphere = clamp(normal.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 ambient = mix(uGroundAmbient, uSkyAmbient, hemisphere);
      vec3 pointLighting = vec3(0.0);
      roughness = mix(clamp(roughness, 0.04, 1.0), 0.12, 0.75);
      vec3 specularColor = mix(vec3(0.04), albedo, metallic);

      for (int i = 0; i < 6; i++) {
        vec3 toLight = uLightPositions[i] - vWorldPosition;
        float distanceToLight = length(toLight);
        vec3 lightDirection = normalize(toLight);
        float diffuse = max(dot(normal, lightDirection), 0.0);
        vec3 halfwayDirection = normalize(lightDirection + normalize(uCameraPosition - vWorldPosition));
        float specular = pow(
          max(dot(normal, halfwayDirection), 0.0),
          mix(64.0, 4.0, roughness)
        );
        float attenuation = 1.0 / (1.0 + 0.08 * distanceToLight + 0.025 * distanceToLight * distanceToLight);
        pointLighting += uLightColors[i] * diffuse * (1.0 - metallic) * attenuation * 2.6;
        pointLighting += uLightColors[i] * specularColor * specular * 0.2 * attenuation * 2.6;
      }

      vec3 lighting = vec3(0.12) + pointLighting;
      if (uLightingMode != 1) lighting += ambient;
      if (uLightingMode == 0) lighting = ambient;
      outColor = vec4(albedo * lighting, 1.0);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Could not allocate a WebGL shader.");

    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader) || "Unknown shader compilation error.";
      gl.deleteShader(shader);
      throw new Error(error);
    }
    return shader;
  }

  function createProgram() {
    const program = gl.createProgram();
    if (!program) throw new Error("Could not allocate a WebGL program.");

    const vertexShader = compileShader(gl.VERTEX_SHADER, vertexShaderSource);
    const fragmentShader = compileShader(gl.FRAGMENT_SHADER, fragmentShaderSource);
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program) || "Unknown shader link error.";
      gl.deleteProgram(program);
      throw new Error(error);
    }
    return program;
  }

  function addQuad(vertices, corners, normal, color, textureCoordinates = null, materialType = null) {
    for (const index of [0, 1, 2, 0, 2, 3]) {
      const uv = textureCoordinates?.[index] ?? [0, 0];
      const textured = materialType ?? (textureCoordinates ? 1 : 0);
      vertices.push(...corners[index], ...normal, ...color, ...uv, textured);
    }
  }

  const roomBounds = { left: -14, right: 14, floor: 0, ceiling: 12, front: 14, back: -30 };
  const playerHalfWidth = 0.35;
  const playerHalfHeight = 0.9;
  const playerEyeOffset = 0.65;
  const rampEdges = [-5, -13, -17, -24];

  function terrainHeightAt(z) {
    if (z > rampEdges[0] || z < rampEdges[3]) return roomBounds.floor;
    if (z > rampEdges[1]) return (rampEdges[0] - z) * 0.3;
    if (z >= rampEdges[2]) return 2.4;
    return (z - rampEdges[3]) * (2.4 / (rampEdges[2] - rampEdges[3]));
  }

  const enemies = [
    { x: -8, z: -15, startX: -8, startZ: -15, centerY: 0.8, halfX: 1.2, halfY: 0.8, halfZ: 0.6, yaw: 0, speed: 1.5, health: 3, alive: true, hitTimer: 0, color: [0.82, 0.12, 0.08] },
    { x: 8, z: -18, startX: 8, startZ: -18, centerY: 0.8, halfX: 1.2, halfY: 0.8, halfZ: 0.6, yaw: 0, speed: 1.35, health: 3, alive: true, hitTimer: 0, color: [0.72, 0.18, 0.08] },
    { x: 0, z: -27, startX: 0, startZ: -27, centerY: 0.8, halfX: 1.2, halfY: 0.8, halfZ: 0.6, yaw: 0, speed: 1.6, health: 3, alive: true, hitTimer: 0, color: [0.9, 0.24, 0.08] },
  ];
  for (const enemy of enemies) enemy.centerY = terrainHeightAt(enemy.z) + enemy.halfY;
  const initialEnemyCount = enemies.length;
  const enemySpawnInterval = 10;
  const maxAliveEnemies = 15;
  const bloodParticles = [];
  const bullets = [];
  let enemySpawnElapsed = 0;

  function addBox(vertices, center, half, color, textured = false) {
    const [x, y, z] = center;
    const [halfX, halfY, halfZ] = half;
    const sideUVs = [
      [0, 0], [halfX * 2, 0],
      [halfX * 2, halfY * 2], [0, halfY * 2],
    ];
    const endUVs = [
      [0, 0], [halfZ * 2, 0],
      [halfZ * 2, halfY * 2], [0, halfY * 2],
    ];
    const topUVs = [
      [0, 0], [halfX * 2, 0],
      [halfX * 2, halfZ * 2], [0, halfZ * 2],
    ];
    const uv = (coordinates) => (textured ? coordinates : null);
    addQuad(vertices, [
      [x - halfX, y - halfY, z + halfZ], [x + halfX, y - halfY, z + halfZ],
      [x + halfX, y + halfY, z + halfZ], [x - halfX, y + halfY, z + halfZ],
    ], [0, 0, 1], color, uv(sideUVs));
    addQuad(vertices, [
      [x + halfX, y - halfY, z - halfZ], [x - halfX, y - halfY, z - halfZ],
      [x - halfX, y + halfY, z - halfZ], [x + halfX, y + halfY, z - halfZ],
    ], [0, 0, -1], color, uv(sideUVs));
    addQuad(vertices, [
      [x + halfX, y - halfY, z + halfZ], [x + halfX, y - halfY, z - halfZ],
      [x + halfX, y + halfY, z - halfZ], [x + halfX, y + halfY, z + halfZ],
    ], [1, 0, 0], color, uv(endUVs));
    addQuad(vertices, [
      [x - halfX, y - halfY, z - halfZ], [x - halfX, y - halfY, z + halfZ],
      [x - halfX, y + halfY, z + halfZ], [x - halfX, y + halfY, z - halfZ],
    ], [-1, 0, 0], color, uv(endUVs));
    addQuad(vertices, [
      [x - halfX, y + halfY, z + halfZ], [x + halfX, y + halfY, z + halfZ],
      [x + halfX, y + halfY, z - halfZ], [x - halfX, y + halfY, z - halfZ],
    ], [0, 1, 0], color, uv(topUVs));
    addQuad(vertices, [
      [x - halfX, y - halfY, z - halfZ], [x + halfX, y - halfY, z - halfZ],
      [x + halfX, y - halfY, z + halfZ], [x - halfX, y - halfY, z + halfZ],
    ], [0, -1, 0], color, uv(topUVs));
  }

  function addOrientedBox(vertices, center, half, color, yaw) {
    const box = [];
    addBox(box, [0, 0, 0], half, color);
    const cosine = Math.cos(yaw);
    const sine = Math.sin(yaw);

    for (let index = 0; index < box.length; index += 12) {
      const x = box[index];
      const y = box[index + 1];
      const z = box[index + 2];
      const normalX = box[index + 3];
      const normalY = box[index + 4];
      const normalZ = box[index + 5];
      vertices.push(
        center[0] + x * cosine + z * sine,
        center[1] + y,
        center[2] - x * sine + z * cosine,
        normalX * cosine + normalZ * sine,
        normalY,
        -normalX * sine + normalZ * cosine,
        box[index + 6],
        box[index + 7],
        box[index + 8],
        box[index + 9],
        box[index + 10],
        box[index + 11],
      );
    }
  }

  function createRoomVertices() {
    const vertices = [];
    const { left, right, floor, ceiling, front, back } = roomBounds;

    addQuad(vertices, [
      [left, floor, front], [left, floor, back],
      [left, ceiling, back], [left, ceiling, front],
    ], [1, 0, 0], [1, 1, 1], [
      [0, 0], [(front - back) * 0.25, 0],
      [(front - back) * 0.25, (ceiling - floor) * 0.25],
      [0, (ceiling - floor) * 0.25],
    ], 2);

    addQuad(vertices, [
      [right, floor, back], [right, floor, front],
      [right, ceiling, front], [right, ceiling, back],
    ], [-1, 0, 0], [1, 1, 1], [
      [0, 0], [(front - back) * 0.25, 0],
      [(front - back) * 0.25, (ceiling - floor) * 0.25],
      [0, (ceiling - floor) * 0.25],
    ], 2);

    addQuad(vertices, [
      [left, floor, back], [right, floor, back],
      [right, ceiling, back], [left, ceiling, back],
    ], [0, 0, 1], [1, 1, 1], [
      [0, 0], [(right - left) * 0.25, 0],
      [(right - left) * 0.25, (ceiling - floor) * 0.25],
      [0, (ceiling - floor) * 0.25],
    ], 2);

    const floorSections = [
      [front, rampEdges[0]],
      [rampEdges[0], rampEdges[1]],
      [rampEdges[1], rampEdges[2]],
      [rampEdges[2], rampEdges[3]],
      [rampEdges[3], back],
    ];
    for (const [sectionFront, sectionBack] of floorSections) {
      const frontHeight = terrainHeightAt(sectionFront);
      const backHeight = terrainHeightAt(sectionBack);
      const normal = normalize([0, sectionFront - sectionBack, backHeight - frontHeight]);
      addQuad(vertices, [
        [left, frontHeight, sectionFront], [right, frontHeight, sectionFront],
        [right, backHeight, sectionBack], [left, backHeight, sectionBack],
      ], normal, [0.9, 0.9, 0.9], [
        [0, 0], [(right - left) * 0.25, 0],
        [(right - left) * 0.25, (sectionFront - sectionBack) * 0.25],
        [0, (sectionFront - sectionBack) * 0.25],
      ]);
    }

    return new Float32Array(vertices);
  }

  function perspective(out, fieldOfView, aspect, near, far) {
    const scale = 1 / Math.tan(fieldOfView / 2);
    out.fill(0);
    out[0] = scale / aspect;
    out[5] = scale;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
  }

  function normalize(vector) {
    const length = Math.hypot(vector[0], vector[1], vector[2]);
    return vector.map((value) => value / length);
  }

  function rayBoxDistance(origin, direction, center, half, angle = 0) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const offsetX = origin[0] - center[0];
    const offsetZ = origin[2] - center[2];
    const localOrigin = [
      offsetX * cosine - offsetZ * sine,
      origin[1] - center[1],
      offsetX * sine + offsetZ * cosine,
    ];
    const localDirection = [
      direction[0] * cosine - direction[2] * sine,
      direction[1],
      direction[0] * sine + direction[2] * cosine,
    ];
    let near = 0;
    let far = Number.POSITIVE_INFINITY;

    for (let axis = 0; axis < 3; axis += 1) {
      if (Math.abs(localDirection[axis]) < 1e-8) {
        if (Math.abs(localOrigin[axis]) > half[axis]) return null;
        continue;
      }

      let first = (-half[axis] - localOrigin[axis]) / localDirection[axis];
      let second = (half[axis] - localOrigin[axis]) / localDirection[axis];
      if (first > second) [first, second] = [second, first];
      near = Math.max(near, first);
      far = Math.min(far, second);
      if (near > far) return null;
    }

    return far < 0 ? null : near;
  }

  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  function dot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function lookAt(out, eye, target, up) {
    const zAxis = normalize([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
    const xAxis = normalize(cross(up, zAxis));
    const yAxis = cross(zAxis, xAxis);

    out[0] = xAxis[0];
    out[1] = yAxis[0];
    out[2] = zAxis[0];
    out[3] = 0;
    out[4] = xAxis[1];
    out[5] = yAxis[1];
    out[6] = zAxis[1];
    out[7] = 0;
    out[8] = xAxis[2];
    out[9] = yAxis[2];
    out[10] = zAxis[2];
    out[11] = 0;
    out[12] = -dot(xAxis, eye);
    out[13] = -dot(yAxis, eye);
    out[14] = -dot(zAxis, eye);
    out[15] = 1;
  }

  try {
    const program = createProgram();
    const vertexArray = gl.createVertexArray();
    const buffer = gl.createBuffer();
    const enemyVertexArray = gl.createVertexArray();
    const enemyBuffer = gl.createBuffer();
    if (!vertexArray || !buffer || !enemyVertexArray || !enemyBuffer) {
      throw new Error("Could not allocate scene geometry.");
    }

    gl.bindVertexArray(vertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const vertices = createRoomVertices();
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const stride = 12 * Float32Array.BYTES_PER_ELEMENT;
    for (const [location, size, offset] of [
      [0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 2, 9], [4, 1, 11],
    ]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset * Float32Array.BYTES_PER_ELEMENT);
    }

    gl.bindVertexArray(enemyVertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, enemyBuffer);
    for (const [location, size, offset] of [
      [0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 2, 9], [4, 1, 11],
    ]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset * Float32Array.BYTES_PER_ELEMENT);
    }

    gl.useProgram(program);
    const projectionLocation = gl.getUniformLocation(program, "uProjection");
    const viewLocation = gl.getUniformLocation(program, "uView");
    const lightingModeLocation = gl.getUniformLocation(program, "uLightingMode");
    gl.uniform3f(gl.getUniformLocation(program, "uSkyAmbient"), 0.95, 0.87, 0.78);
    gl.uniform3f(gl.getUniformLocation(program, "uGroundAmbient"), 0.43, 0.41, 0.48);
    const cameraPositionLocation = gl.getUniformLocation(program, "uCameraPosition");
    const diffuseTexture = gl.createTexture();
    const displacementTexture = gl.createTexture();
    const normalTexture = gl.createTexture();
    const roughnessTexture = gl.createTexture();
    const wallDiffuseTexture = gl.createTexture();
    const wallNormalTexture = gl.createTexture();
    const wallArmTexture = gl.createTexture();
    if (
      !diffuseTexture || !displacementTexture || !normalTexture || !roughnessTexture
      || !wallDiffuseTexture || !wallNormalTexture || !wallArmTexture
    ) {
      throw new Error("Could not allocate room material textures.");
    }

    function initializeTexture(texture, initialPixel) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array(initialPixel),
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
    }

    initializeTexture(diffuseTexture, [255, 255, 255, 255]);
    initializeTexture(displacementTexture, [128, 128, 128, 255]);
    initializeTexture(normalTexture, [128, 128, 255, 255]);
    initializeTexture(roughnessTexture, [255, 255, 255, 255]);
    initializeTexture(wallDiffuseTexture, [255, 255, 255, 255]);
    initializeTexture(wallNormalTexture, [128, 128, 255, 255]);
    initializeTexture(wallArmTexture, [255, 255, 0, 255]);
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, "uDiffuseTexture"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "uDisplacementTexture"), 1);
    gl.uniform1i(gl.getUniformLocation(program, "uNormalTexture"), 2);
    gl.uniform1i(gl.getUniformLocation(program, "uRoughnessTexture"), 3);
    gl.uniform1i(gl.getUniformLocation(program, "uWallDiffuseTexture"), 4);
    gl.uniform1i(gl.getUniformLocation(program, "uWallNormalTexture"), 5);
    gl.uniform1i(gl.getUniformLocation(program, "uWallArmTexture"), 6);
    gl.uniform3fv(gl.getUniformLocation(program, "uLightPositions[0]"), new Float32Array([
      -3, 5, -2.5,
      3, 5, -6,
      -10, 6, -8,
      10, 6, -14,
      -10, 6, -23,
      10, 6, -27,
    ]));
    gl.uniform3fv(gl.getUniformLocation(program, "uLightColors[0]"), new Float32Array([
      1.7, 0.52, 0.22,
      0.3, 0.78, 1.5,
      1.6, 0.5, 0.18,
      0.28, 0.72, 1.55,
      1.7, 0.48, 0.18,
      0.3, 0.7, 1.5,
    ]));
    gl.uniform1i(lightingModeLocation, 2);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0.035, 0.025, 0.04, 1);

    const projection = new Float32Array(16);
    const view = new Float32Array(16);
    const player = { x: 0, z: 8, centerY: playerHalfHeight, velocityY: 0, jumpsUsed: 0 };
    const eye = [player.x, player.centerY + playerEyeOffset, player.z];
    const target = [player.x, eye[1], player.z - 1];
    const lookDistance = 7.8;
    let yaw = 0;
    let pitch = 0;

    function setLightingMode(mode) {
      const modes = { ambient: 0, point: 1, mixed: 2 };
      if (!Object.hasOwn(modes, mode)) throw new Error(`Unknown lighting mode: ${mode}`);
      gl.useProgram(program);
      gl.uniform1i(lightingModeLocation, modes[mode]);
      render();
    }

    function overlapsHorizontal(
      x,
      z,
      obstacle,
      halfX = playerHalfWidth,
      halfZ = playerHalfWidth,
      angle = yaw,
    ) {
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const obstacleAngle = obstacle.angle || 0;
      const obstacleCosine = Math.cos(obstacleAngle);
      const obstacleSine = Math.sin(obstacleAngle);
      const bodyAxes = [[cosine, sine], [sine, -cosine]];
      const obstacleAxes = [
        [obstacleCosine, obstacleSine],
        [obstacleSine, -obstacleCosine],
      ];
      const axes = [...bodyAxes, ...obstacleAxes];
      const [obstacleX, , obstacleZ] = obstacle.center;
      const [obstacleHalfX, , obstacleHalfZ] = obstacle.half;

      for (const [axisX, axisZ] of axes) {
        const bodyRadius = halfX * Math.abs(axisX * bodyAxes[0][0] + axisZ * bodyAxes[0][1])
          + halfZ * Math.abs(axisX * bodyAxes[1][0] + axisZ * bodyAxes[1][1]);
        const obstacleRadius =
          obstacleHalfX * Math.abs(axisX * obstacleAxes[0][0] + axisZ * obstacleAxes[0][1])
          + obstacleHalfZ * Math.abs(axisX * obstacleAxes[1][0] + axisZ * obstacleAxes[1][1]);
        const separation = Math.abs((obstacleX - x) * axisX + (obstacleZ - z) * axisZ);
        if (separation >= bodyRadius + obstacleRadius) return false;
      }

      return true;
    }

    function canOccupy(x, z, centerY, angle, halfX, halfY, halfZ, movingEnemy = null) {
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const extentX = halfX * Math.abs(cosine) + halfZ * Math.abs(sine);
      const extentZ = halfX * Math.abs(sine) + halfZ * Math.abs(cosine);
      if (
        x - extentX < roomBounds.left || x + extentX > roomBounds.right
        || z - extentZ < roomBounds.back || z + extentZ > roomBounds.front
      ) {
        return false;
      }

      function overlapsBody(otherBody) {
        const verticallySeparated =
          centerY + halfY <= otherBody.center[1] - otherBody.half[1]
          || centerY - halfY >= otherBody.center[1] + otherBody.half[1];
        return !verticallySeparated && overlapsHorizontal(x, z, otherBody, halfX, halfZ, angle);
      }

      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        if (enemy === movingEnemy) continue;
        const enemyBox = {
          center: [enemy.x, enemy.centerY, enemy.z],
          half: [enemy.halfX, enemy.halfY, enemy.halfZ],
          angle: enemy.yaw,
        };
        if (overlapsBody(enemyBox)) return false;
      }

      if (movingEnemy) {
        const playerBox = {
          center: [player.x, player.centerY, player.z],
          half: [playerHalfWidth, playerHalfHeight, playerHalfWidth],
          angle: yaw,
        };
        if (overlapsBody(playerBox)) return false;
      }

      return true;
    }

    function moveBody(body, deltaX, deltaZ, angle, halfX, halfY, halfZ, movingEnemy = null) {
      const steps = Math.max(1, Math.ceil(Math.hypot(deltaX, deltaZ) / 0.1));
      const stepX = deltaX / steps;
      const stepZ = deltaZ / steps;
      const canMoveTo = (x, z) => canOccupy(
        x,
        z,
        body.centerY,
        angle,
        halfX,
        halfY,
        halfZ,
        movingEnemy,
      );

      for (let step = 0; step < steps; step += 1) {
        if (canMoveTo(body.x + stepX, body.z + stepZ)) {
          body.x += stepX;
          body.z += stepZ;
          continue;
        }
        const movedX = canMoveTo(body.x + stepX, body.z);
        const movedZ = canMoveTo(body.x, body.z + stepZ);
        if (movedX) body.x += stepX;
        if (movedZ) body.z += stepZ;
        if (!movedX && !movedZ) {
          const perpendicularX = -stepZ;
          const perpendicularZ = stepX;
          if (canMoveTo(body.x + perpendicularX, body.z + perpendicularZ)) {
            body.x += perpendicularX;
            body.z += perpendicularZ;
          } else if (canMoveTo(body.x - perpendicularX, body.z - perpendicularZ)) {
            body.x -= perpendicularX;
            body.z -= perpendicularZ;
          }
        }
      }
    }

    function spawnEnemy() {
      if (enemies.filter((enemy) => enemy.alive).length >= maxAliveEnemies) return;

      const template = enemies[0];
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const x = roomBounds.left + template.halfX
          + Math.random() * (roomBounds.right - roomBounds.left - template.halfX * 2);
        const z = roomBounds.back + template.halfZ
          + Math.random() * (roomBounds.front - roomBounds.back - template.halfZ * 2);
        if (Math.hypot(x - player.x, z - player.z) < 8) continue;

        const enemy = {
          ...template,
          x,
          z,
          centerY: terrainHeightAt(z) + template.halfY,
          startX: x,
          startZ: z,
          color: [...template.color],
          health: 3,
          alive: true,
          hitTimer: 0,
        };
        if (!canOccupy(
          x,
          z,
          enemy.centerY,
          enemy.yaw,
          enemy.halfX,
          enemy.halfY,
          enemy.halfZ,
          enemy,
        )) continue;

        const reusableEnemy = enemies.find(
          (existing, index) => index >= initialEnemyCount && !existing.alive,
        );
        if (reusableEnemy) Object.assign(reusableEnemy, enemy);
        else enemies.push(enemy);
        return;
      }
    }

    function updateEnemies(deltaTime) {
      enemySpawnElapsed += deltaTime;
      if (enemySpawnElapsed >= enemySpawnInterval) {
        enemySpawnElapsed -= enemySpawnInterval;
        spawnEnemy();
      }

      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        enemy.hitTimer = Math.max(0, enemy.hitTimer - deltaTime);
        enemy.centerY = terrainHeightAt(enemy.z) + enemy.halfY;
        const deltaX = player.x - enemy.x;
        const deltaZ = player.z - enemy.z;
        const distance = Math.hypot(deltaX, deltaZ);
        enemy.yaw = Math.atan2(-deltaX, -deltaZ);
        const stoppingDistance = 1.15;
        if (distance <= stoppingDistance) continue;

        const distanceToMove = Math.min(enemy.speed * deltaTime, distance - stoppingDistance);
        moveBody(
          enemy,
          (deltaX / distance) * distanceToMove,
          (deltaZ / distance) * distanceToMove,
          enemy.yaw,
          enemy.halfX,
          enemy.halfY,
          enemy.halfZ,
          enemy,
        );
        enemy.centerY = terrainHeightAt(enemy.z) + enemy.halfY;
      }
    }

    function spawnBlood(position) {
      for (let index = 0; index < 14; index += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.2 + Math.random() * 2.2;
        bloodParticles.push({
          position: [...position],
          velocity: [
            Math.cos(angle) * speed,
            1.2 + Math.random() * 2.2,
            Math.sin(angle) * speed,
          ],
          life: 0.45 + Math.random() * 0.35,
          size: 0.035 + Math.random() * 0.045,
          color: [
            0.62 + Math.random() * 0.38,
            0.008 + Math.random() * 0.035,
            0.015 + Math.random() * 0.035,
          ],
        });
      }
    }

    function damageEnemy(enemy, position, damage) {
      enemy.health -= damage;
      enemy.hitTimer = 0.18;
      spawnBlood(position);
      if (enemy.health <= 0) enemy.alive = false;
    }

    function isHeadshot(enemy, position) {
      const offsetX = position[0] - enemy.x;
      const offsetZ = position[2] - enemy.z;
      const cosine = Math.cos(enemy.yaw);
      const sine = Math.sin(enemy.yaw);
      const localX = offsetX * cosine - offsetZ * sine;
      const localY = position[1] - enemy.centerY;
      const localZ = offsetX * sine + offsetZ * cosine;
      return localY >= enemy.halfY * 0.35
        && Math.abs(localX) <= enemy.halfX * 0.55
        && Math.abs(localZ) <= enemy.halfZ * 0.75;
    }

    function updateBullets(deltaTime) {
      for (let index = bullets.length - 1; index >= 0; index -= 1) {
        const bullet = bullets[index];
        const travelDistance = Math.min(bullet.speed * deltaTime, bullet.maxDistance - bullet.distance);
        const previousPosition = bullet.position;
        const nextPosition = previousPosition.map(
          (value, axis) => value + bullet.direction[axis] * travelDistance,
        );
        let hitEnemy = null;
        let hitDistance = Number.POSITIVE_INFINITY;

        for (const enemy of enemies) {
          if (!enemy.alive) continue;
          const distance = rayBoxDistance(
            previousPosition,
            bullet.direction,
            [enemy.x, enemy.centerY, enemy.z],
            [
              enemy.halfX + bullet.size,
              enemy.halfY + bullet.size,
              enemy.halfZ + bullet.size,
            ],
            enemy.yaw,
          );
          if (distance !== null && distance <= travelDistance && distance < hitDistance) {
            hitEnemy = enemy;
            hitDistance = distance;
          }
        }

        if (hitEnemy) {
          const impact = previousPosition.map(
            (value, axis) => value + bullet.direction[axis] * hitDistance,
          );
          const headshot = isHeadshot(hitEnemy, impact);
          damageEnemy(hitEnemy, impact, bullet.damage * (headshot ? 2 : 1));
          bullets.splice(index, 1);
          continue;
        }
        bullet.position = nextPosition;
        bullet.distance += travelDistance;
        if (bullet.distance >= bullet.maxDistance) bullets.splice(index, 1);
      }
    }

    function updateBloodParticles(deltaTime) {
      for (let index = bloodParticles.length - 1; index >= 0; index -= 1) {
        const particle = bloodParticles[index];
        particle.life -= deltaTime;
        if (particle.life <= 0) {
          bloodParticles.splice(index, 1);
          continue;
        }

        particle.velocity[1] -= 5.5 * deltaTime;
        for (let axis = 0; axis < 3; axis += 1) {
          particle.position[axis] += particle.velocity[axis] * deltaTime;
        }
      }
    }

    function updateVertical(deltaTime, jumpRequested) {
      if (jumpRequested && player.jumpsUsed < 2) {
        player.velocityY = player.jumpsUsed === 0 ? 9.5 : 8.5;
        player.jumpsUsed += 1;
      }

      player.velocityY -= 22 * deltaTime;
      player.centerY += player.velocityY * deltaTime;

      const floorHeight = terrainHeightAt(player.z);
      if (player.velocityY <= 0 && player.centerY - playerHalfHeight <= floorHeight) {
        player.centerY = floorHeight + playerHalfHeight;
        player.velocityY = 0;
        player.jumpsUsed = 0;
      }

      if (player.centerY + playerHalfHeight > roomBounds.ceiling) {
        player.centerY = roomBounds.ceiling - playerHalfHeight;
        player.velocityY = 0;
      }
    }

    function control(
      yawDelta,
      pitchDelta,
      forwardDistance,
      strafeDistance,
      deltaTime = 0,
      jumpRequested = false,
    ) {
      yaw += yawDelta;
      pitch = Math.max(-1.2, Math.min(1.2, pitch + pitchDelta));
      updateVertical(deltaTime, jumpRequested);
      moveBody(
        player,
        Math.sin(yaw) * forwardDistance + Math.cos(yaw) * strafeDistance,
        -Math.cos(yaw) * forwardDistance + Math.sin(yaw) * strafeDistance,
        yaw,
        playerHalfWidth,
        playerHalfHeight,
        playerHalfWidth,
      );
      const floorHeight = terrainHeightAt(player.z);
      if (player.velocityY <= 0 && player.centerY - playerHalfHeight < floorHeight) {
        player.centerY = floorHeight + playerHalfHeight;
        player.velocityY = 0;
        player.jumpsUsed = 0;
      }
      updateEnemies(deltaTime);
      updateBullets(deltaTime);
      updateBloodParticles(deltaTime);
      eye[0] = player.x;
      eye[1] = player.centerY + playerEyeOffset;
      eye[2] = player.z;
      const horizontalDistance = Math.cos(pitch) * lookDistance;
      target[0] = eye[0] + Math.sin(yaw) * horizontalDistance;
      target[1] = eye[1] + Math.sin(pitch) * lookDistance;
      target[2] = eye[2] - Math.cos(yaw) * horizontalDistance;
      render();
    }

    let lastShotTime = Number.NEGATIVE_INFINITY;
    const shotCooldown = 0.25;

    function shoot(damage = 1) {
      const now = performance.now() / 1000;
      if (now - lastShotTime < shotCooldown) return false;
      lastShotTime = now;
      const direction = normalize([
        target[0] - eye[0],
        target[1] - eye[1],
        target[2] - eye[2],
      ]);
      const position = eye.map((value, axis) => value + direction[axis] * 0.65);
      bullets.push({
        position,
        direction,
        speed: 48,
        distance: 0,
        maxDistance: 45,
        size: 0.045,
        damage,
      });
      render();
      return true;
    }

    function reset() {
      player.x = 0;
      player.z = 8;
      player.centerY = terrainHeightAt(player.z) + playerHalfHeight;
      player.velocityY = 0;
      player.jumpsUsed = 0;
      yaw = 0;
      pitch = 0;
      lastShotTime = Number.NEGATIVE_INFINITY;
      enemies.length = initialEnemyCount;
      enemySpawnElapsed = 0;
      for (const enemy of enemies) {
        enemy.x = enemy.startX;
        enemy.z = enemy.startZ;
        enemy.centerY = terrainHeightAt(enemy.z) + enemy.halfY;
        enemy.yaw = 0;
        enemy.health = 3;
        enemy.alive = true;
        enemy.hitTimer = 0;
      }
      bloodParticles.length = 0;
      bullets.length = 0;
      eye[0] = player.x;
      eye[1] = player.centerY + playerEyeOffset;
      eye[2] = player.z;
      target[0] = eye[0];
      target[1] = eye[1];
      target[2] = eye[2] - 1;
      render();
    }

    function turn(yawDelta, pitchDelta) {
      control(yawDelta, pitchDelta, 0, 0);
    }

    let activePointerId = null;
    let previousPointerX = 0;
    let previousPointerY = 0;

    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      activePointerId = event.pointerId;
      previousPointerX = event.clientX;
      previousPointerY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener("pointermove", (event) => {
      if (event.pointerId !== activePointerId) return;
      const deltaX = event.clientX - previousPointerX;
      const deltaY = event.clientY - previousPointerY;
      previousPointerX = event.clientX;
      previousPointerY = event.clientY;
      turn(deltaX * 0.006, -deltaY * 0.006);
    });

    function endPointer(event) {
      if (event.pointerId === activePointerId) activePointerId = null;
    }

    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);

    let weaponRenderer = null;
    let selectedWeapon = 0;

    function selectWeapon(index) {
      if (!Number.isInteger(index) || index < 0 || index > 1) {
        throw new RangeError(`Unknown weapon selection: ${index}`);
      }
      selectedWeapon = index;
      weaponRenderer?.select(index);
      render();
    }

    function render() {
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
      const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);
      perspective(projection, Math.PI / 3, width / height, 0.1, 100);
      lookAt(view, eye, target, [0, 1, 0]);
      gl.uniform3fv(cameraPositionLocation, eye);
      gl.uniformMatrix4fv(projectionLocation, false, projection);
      gl.uniformMatrix4fv(viewLocation, false, view);
      gl.bindVertexArray(vertexArray);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, diffuseTexture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, displacementTexture);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, normalTexture);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, roughnessTexture);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, wallDiffuseTexture);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, wallNormalTexture);
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, wallArmTexture);
      gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 12);

      const enemyVertices = [];
      const demonModelsRendered = weaponRenderer?.renderEnemies(projection, view, enemies) ?? false;
      if (!demonModelsRendered) {
        for (const enemy of enemies) {
          if (!enemy.alive) continue;
          addOrientedBox(
            enemyVertices,
            [enemy.x, enemy.centerY, enemy.z],
            [enemy.halfX, enemy.halfY, enemy.halfZ],
            enemy.hitTimer > 0 ? [1, 0.72, 0.72] : enemy.color,
            enemy.yaw,
          );
        }
      }
      for (const particle of bloodParticles) {
        addBox(
          enemyVertices,
          particle.position,
          [particle.size, particle.size, particle.size],
          particle.color,
        );
      }
      for (const bullet of bullets) {
        addBox(
          enemyVertices,
          bullet.position,
          [bullet.size, bullet.size, bullet.size],
          [1, 0.62, 0.12],
        );
      }
      gl.useProgram(program);
      gl.uniformMatrix4fv(projectionLocation, false, projection);
      gl.uniformMatrix4fv(viewLocation, false, view);
      gl.bindVertexArray(enemyVertexArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, enemyBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(enemyVertices), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, enemyVertices.length / 12);
      weaponRenderer?.render(projection);
    }

    function loadMaterialTexture(texture, path, internalFormat) {
      return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            internalFormat,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            image,
          );
          gl.generateMipmap(gl.TEXTURE_2D);
          resolve();
        };
        image.onerror = () => reject(new Error(`Could not load room material: ${path}`));
        image.src = path;
      });
    }

    window.roomScene = { render, turn, control, reset, setLightingMode, selectWeapon, shoot };
    window.addEventListener("resize", render);
    Promise.all([
      loadMaterialTexture(diffuseTexture, "img/forest_ground_04_diff_1k.jpg", gl.SRGB8_ALPHA8),
      loadMaterialTexture(displacementTexture, "img/forest_ground_04_disp_1k.png", gl.RGBA8),
      loadMaterialTexture(normalTexture, "img/forest_ground_04_nor_gl_1k.png", gl.RGBA8),
      loadMaterialTexture(roughnessTexture, "img/forest_ground_04_rough_1k.png", gl.RGBA8),
      loadMaterialTexture(wallDiffuseTexture, "img/dark_rock_diff_1k.jpg", gl.SRGB8_ALPHA8),
      loadMaterialTexture(wallNormalTexture, "img/dark_rock_nor_gl_1k.jpg", gl.RGBA8),
      loadMaterialTexture(wallArmTexture, "img/dark_rock_arm_1k.jpg", gl.RGBA8),
    ]).then(render).catch((error) => {
      showError("The room material images could not be loaded.", error);
    });
    window.createWeaponRenderer(gl, (error) => {
      showError("The demon model could not be loaded; block enemies are shown instead.", error);
    }).then((renderer) => {
      weaponRenderer = renderer;
      weaponRenderer.select(selectedWeapon);
      render();
    }).catch((error) => {
      showError("The weapon model could not be loaded.", error);
    });
  } catch (error) {
    showError("The WebGL2 room could not be initialized.", error);
    window.roomScene = {
      render() {},
      turn() {},
      control() {},
      reset() {},
      setLightingMode() {},
      selectWeapon() {},
      shoot() {},
    };
  }
})();
