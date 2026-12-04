(() => {
  const componentCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const componentReaders = {
    5121: { size: 1, read: (view, offset) => view.getUint8(offset) },
    5123: { size: 2, read: (view, offset) => view.getUint16(offset, true) },
    5125: { size: 4, read: (view, offset) => view.getUint32(offset, true) },
    5126: { size: 4, read: (view, offset) => view.getFloat32(offset, true) },
  };

  function multiplyMatrices(a, b) {
    const result = new Float32Array(16);
    for (let column = 0; column < 4; column += 1) {
      for (let row = 0; row < 4; row += 1) {
        result[column * 4 + row] =
          a[row] * b[column * 4]
          + a[4 + row] * b[column * 4 + 1]
          + a[8 + row] * b[column * 4 + 2]
          + a[12 + row] * b[column * 4 + 3];
      }
    }
    return result;
  }

  function translationMatrix(x, y, z) {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      x, y, z, 1,
    ]);
  }

  function scaleMatrix(scale) {
    return new Float32Array([
      scale, 0, 0, 0,
      0, scale, 0, 0,
      0, 0, scale, 0,
      0, 0, 0, 1,
    ]);
  }

  function rotationXMatrix(angle) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return new Float32Array([
      1, 0, 0, 0,
      0, cosine, sine, 0,
      0, -sine, cosine, 0,
      0, 0, 0, 1,
    ]);
  }

  function rotationYMatrix(angle) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return new Float32Array([
      cosine, 0, -sine, 0,
      0, 1, 0, 0,
      sine, 0, cosine, 0,
      0, 0, 0, 1,
    ]);
  }

  function nodeMatrix(node) {
    if (node.matrix) return new Float32Array(node.matrix);

    const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
    const [scaleX, scaleY, scaleZ] = node.scale || [1, 1, 1];
    const [translateX, translateY, translateZ] = node.translation || [0, 0, 0];
    const xx = x * x;
    const yy = y * y;
    const zz = z * z;
    const xy = x * y;
    const xz = x * z;
    const yz = y * z;
    const wx = w * x;
    const wy = w * y;
    const wz = w * z;

    return new Float32Array([
      (1 - 2 * (yy + zz)) * scaleX,
      (2 * (xy + wz)) * scaleX,
      (2 * (xz - wy)) * scaleX,
      0,
      (2 * (xy - wz)) * scaleY,
      (1 - 2 * (xx + zz)) * scaleY,
      (2 * (yz + wx)) * scaleY,
      0,
      (2 * (xz + wy)) * scaleZ,
      (2 * (yz - wx)) * scaleZ,
      (1 - 2 * (xx + yy)) * scaleZ,
      0,
      translateX,
      translateY,
      translateZ,
      1,
    ]);
  }

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Could not allocate a weapon shader.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader) || "Unknown weapon shader compilation error.";
      gl.deleteShader(shader);
      throw new Error(error);
    }
    return shader;
  }

  function createProgram(gl) {
    const vertexSource = `#version 300 es
      in vec3 aPosition;
      in vec3 aNormal;
      in vec2 aTexCoord;
      uniform mat4 uProjection;
      uniform mat4 uModelView;
      out vec3 vNormal;
      out vec2 vTexCoord;

      void main() {
        gl_Position = uProjection * uModelView * vec4(aPosition, 1.0);
        vNormal = mat3(uModelView) * aNormal;
        vTexCoord = aTexCoord;
      }
    `;
    const fragmentSource = `#version 300 es
      precision highp float;
      in vec3 vNormal;
      in vec2 vTexCoord;
      uniform sampler2D uTexture;
      uniform vec4 uBaseColor;
      out vec4 outColor;

      void main() {
        vec4 color = texture(uTexture, vTexCoord) * uBaseColor;
        float diffuse = max(dot(normalize(vNormal), normalize(vec3(0.25, 0.4, 1.0))), 0.0);
        outColor = vec4(color.rgb * (0.78 + 0.22 * diffuse), color.a);
      }
    `;
    const program = gl.createProgram();
    if (!program) throw new Error("Could not allocate the weapon rendering program.");

    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.bindAttribLocation(program, 0, "aPosition");
    gl.bindAttribLocation(program, 1, "aNormal");
    gl.bindAttribLocation(program, 2, "aTexCoord");
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program) || "Unknown weapon program linking error.";
      gl.deleteProgram(program);
      throw new Error(error);
    }
    return program;
  }

  async function readGlb(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not fetch weapon model (${response.status}).`);
    const data = await response.arrayBuffer();
    const view = new DataView(data);
    if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
      throw new Error("Weapon model is not a valid glTF 2.0 binary file.");
    }

    let offset = 12;
    let json = null;
    let binary = null;
    while (offset < data.byteLength) {
      const length = view.getUint32(offset, true);
      const type = view.getUint32(offset + 4, true);
      offset += 8;
      const chunk = data.slice(offset, offset + length);
      offset += length;
      if (type === 0x4e4f534a) {
        json = JSON.parse(new TextDecoder().decode(chunk));
      } else if (type === 0x004e4942) {
        binary = chunk;
      }
    }

    if (!json || !binary) throw new Error("Weapon GLB is missing its JSON or binary chunk.");
    if ((json.extensionsRequired || []).includes("KHR_draco_mesh_compression")) {
      throw new Error("Weapon GLB still requires Draco decompression.");
    }
    return { json, binary };
  }

  function readAccessor(document, binary, accessorIndex) {
    const accessor = document.accessors[accessorIndex];
    if (!accessor) throw new Error(`Weapon GLB is missing accessor ${accessorIndex}.`);
    const bufferView = document.bufferViews[accessor.bufferView];
    const reader = componentReaders[accessor.componentType];
    const componentCount = componentCounts[accessor.type];
    if (!accessor || !bufferView || !reader || !componentCount || accessor.sparse) {
      throw new Error(`Weapon GLB uses an unsupported accessor (${accessorIndex}).`);
    }

    const dataView = new DataView(binary);
    const offset = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
    const stride = bufferView.byteStride || reader.size * componentCount;
    const values = new Array(accessor.count * componentCount);
    for (let index = 0; index < accessor.count; index += 1) {
      for (let component = 0; component < componentCount; component += 1) {
        values[index * componentCount + component] = reader.read(
          dataView,
          offset + index * stride + component * reader.size,
        );
      }
    }
    return { values, count: accessor.count, componentCount };
  }

  function transformPosition(matrix, x, y, z) {
    return [
      matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
      matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
      matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
    ];
  }

  function transformNormal(matrix, x, y, z) {
    const normal = [
      matrix[0] * x + matrix[4] * y + matrix[8] * z,
      matrix[1] * x + matrix[5] * y + matrix[9] * z,
      matrix[2] * x + matrix[6] * y + matrix[10] * z,
    ];
    const length = Math.hypot(...normal) || 1;
    return normal.map((value) => value / length);
  }

  function buildGeometry(document, binary, excludedNodes) {
    const groups = new Map();
    const minimum = [Infinity, Infinity, Infinity];
    const maximum = [-Infinity, -Infinity, -Infinity];

    function appendNode(nodeIndex, parentMatrix) {
      const node = document.nodes[nodeIndex];
      if (excludedNodes.has(node.name)) return;
      const worldMatrix = multiplyMatrices(parentMatrix, nodeMatrix(node));
      if (node.mesh !== undefined) {
        for (const primitive of document.meshes[node.mesh].primitives) {
          if (primitive.mode !== undefined && primitive.mode !== 4) {
            throw new Error("Weapon GLB contains a non-triangle mesh.");
          }
          const positionData = readAccessor(document, binary, primitive.attributes.POSITION);
          const normalData = readAccessor(document, binary, primitive.attributes.NORMAL);
          const texCoordData = readAccessor(document, binary, primitive.attributes.TEXCOORD_0);
          if (
            positionData.componentCount !== 3
            || normalData.componentCount !== 3
            || texCoordData.componentCount !== 2
            || normalData.count !== positionData.count
            || texCoordData.count !== positionData.count
          ) {
            throw new Error("Weapon mesh attributes have inconsistent vertex counts.");
          }

          const materialIndex = primitive.material ?? 0;
          let group = groups.get(materialIndex);
          if (!group) {
            group = { positions: [], normals: [], texCoords: [], indices: [] };
            groups.set(materialIndex, group);
          }
          const vertexOffset = group.positions.length / 3;
          for (let index = 0; index < positionData.count; index += 1) {
            const position = transformPosition(
              worldMatrix,
              ...positionData.values.slice(index * 3, index * 3 + 3),
            );
            const normal = transformNormal(
              worldMatrix,
              ...normalData.values.slice(index * 3, index * 3 + 3),
            );
            group.positions.push(...position);
            group.normals.push(...normal);
            group.texCoords.push(...texCoordData.values.slice(index * 2, index * 2 + 2));
            for (let axis = 0; axis < 3; axis += 1) {
              minimum[axis] = Math.min(minimum[axis], position[axis]);
              maximum[axis] = Math.max(maximum[axis], position[axis]);
            }
          }

          if (primitive.indices === undefined) {
            for (let index = 0; index < positionData.count; index += 1) {
              group.indices.push(vertexOffset + index);
            }
          } else {
            const indexData = readAccessor(document, binary, primitive.indices);
            for (const index of indexData.values) group.indices.push(vertexOffset + index);
          }
        }
      }
      for (const childIndex of node.children || []) appendNode(childIndex, worldMatrix);
    }

    const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const scene = document.scenes[document.scene || 0];
    if (!scene) throw new Error("Weapon GLB does not contain a scene.");
    for (const nodeIndex of scene.nodes) appendNode(nodeIndex, identity);
    if (!groups.size) throw new Error("Weapon GLB contains no renderable geometry.");

    const center = minimum.map((value, axis) => (value + maximum[axis]) / 2);
    const positions = [];
    const normals = [];
    const texCoords = [];
    const indices = [];
    const draws = [];
    for (const [materialIndex, group] of groups) {
      const vertexOffset = positions.length / 3;
      const firstIndex = indices.length;
      positions.push(...group.positions);
      normals.push(...group.normals);
      texCoords.push(...group.texCoords);
      for (const index of group.indices) indices.push(vertexOffset + index);
      draws.push({
        materialIndex,
        indexCount: group.indices.length,
        indexOffset: firstIndex * Uint32Array.BYTES_PER_ELEMENT,
      });
    }

    const interleaved = new Float32Array(positions.length / 3 * 8);
    for (let index = 0; index < positions.length / 3; index += 1) {
      interleaved.set(positions.slice(index * 3, index * 3 + 3), index * 8);
      interleaved.set(normals.slice(index * 3, index * 3 + 3), index * 8 + 3);
      interleaved.set(texCoords.slice(index * 2, index * 2 + 2), index * 8 + 6);
    }
    return {
      center,
      size: minimum.map((value, axis) => maximum[axis] - value),
      vertices: interleaved,
      indices: new Uint32Array(indices),
      draws,
    };
  }

  async function createTexture(gl, document, binary, textureInfo) {
    if (!textureInfo) throw new Error("Weapon material has no base-color texture.");
    const texture = document.textures[textureInfo.index];
    const image = document.images[texture.source];
    const view = document.bufferViews[image.bufferView];
    const imageBytes = binary.slice(
      view.byteOffset || 0,
      (view.byteOffset || 0) + view.byteLength,
    );
    const bitmap = await createImageBitmap(new Blob([imageBytes], { type: image.mimeType }));
    const handle = gl.createTexture();
    if (!handle) throw new Error("Could not allocate a weapon texture.");

    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    bitmap.close();
    gl.generateMipmap(gl.TEXTURE_2D);
    const sampler = document.samplers?.[texture.sampler] || {};
    const wrapModes = { 33071: gl.CLAMP_TO_EDGE, 33648: gl.MIRRORED_REPEAT, 10497: gl.REPEAT };
    const filters = {
      9728: gl.NEAREST,
      9729: gl.LINEAR,
      9984: gl.NEAREST_MIPMAP_NEAREST,
      9985: gl.LINEAR_MIPMAP_NEAREST,
      9986: gl.NEAREST_MIPMAP_LINEAR,
      9987: gl.LINEAR_MIPMAP_LINEAR,
    };
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapModes[sampler.wrapS] || gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapModes[sampler.wrapT] || gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filters[sampler.magFilter] || gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      filters[sampler.minFilter] || gl.LINEAR_MIPMAP_LINEAR,
    );
    return handle;
  }

  const weaponAssets = [
    {
      url: "props/guns/bolt_action_rifle_7_62.glb",
      translation: [0.22, -0.22, -0.58],
      pitch: 18,
      yaw: 110,
      scale: 0.92,
      excludedNodes: ["bolt_action_rifle_7_62_bolt_b", "bolt_action_rifle_7_62_bullet_54mm"],
    },
    {
      url: "props/guns/magiaz-gun-2517_compressed-reduced-reduced.glb",
      translation: [0.38, -0.3, -0.9],
      pitch: 12,
      yaw: 200,
      scale: 0.48,
      excludedNodes: [],
    },
  ];

  const enemyAsset = {
    url: "props/enemies/quaternius-demon.glb",
    translation: [0, 0, 0],
    pitch: 0,
    yaw: 0,
    scale: 1,
    excludedNodes: [],
  };

  async function loadWeapon(gl, asset, program, uniforms) {
    const { json, binary } = await readGlb(asset.url);
    const geometry = buildGeometry(json, binary, new Set(asset.excludedNodes));
    const materials = await Promise.all(json.materials.map(async (material) => {
      const textureInfo = material.pbrMetallicRoughness?.baseColorTexture;
      return {
        texture: await createTexture(gl, json, binary, textureInfo),
        baseColor: material.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1],
      };
    }));
    for (const draw of geometry.draws) {
      if (!materials[draw.materialIndex]) {
        throw new Error(`Weapon mesh references missing material ${draw.materialIndex}.`);
      }
    }

    const vertexArray = gl.createVertexArray();
    const vertexBuffer = gl.createBuffer();
    const indexBuffer = gl.createBuffer();
    if (!vertexArray || !vertexBuffer || !indexBuffer) {
      throw new Error("Could not allocate weapon geometry buffers.");
    }

    gl.bindVertexArray(vertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);
    const stride = 8 * Float32Array.BYTES_PER_ELEMENT;
    for (const [location, size, offset] of [[0, 3, 0], [1, 3, 3], [2, 2, 6]]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset * Float32Array.BYTES_PER_ELEMENT);
    }

    const modelView = multiplyMatrices(
      translationMatrix(...asset.translation),
      multiplyMatrices(
        rotationXMatrix(asset.pitch * Math.PI / 180),
        multiplyMatrices(
          rotationYMatrix(asset.yaw * Math.PI / 180),
          multiplyMatrices(
            scaleMatrix(asset.scale),
            translationMatrix(...geometry.center.map((value) => -value)),
          ),
        ),
      ),
    );

    return {
      center: geometry.center,
      size: geometry.size,
      draw(projection, modelViewTransform = modelView) {
        gl.bindVertexArray(vertexArray);
        gl.uniformMatrix4fv(uniforms.projection, false, projection);
        gl.uniformMatrix4fv(uniforms.modelView, false, modelViewTransform);
        for (const drawCall of geometry.draws) {
          const material = materials[drawCall.materialIndex];
          gl.bindTexture(gl.TEXTURE_2D, material.texture);
          gl.uniform4fv(uniforms.baseColor, material.baseColor);
          gl.drawElements(gl.TRIANGLES, drawCall.indexCount, gl.UNSIGNED_INT, drawCall.indexOffset);
        }
      },
    };
  }

  window.createWeaponRenderer = async (gl, onEnemyModelError) => {
    const program = createProgram(gl);
    const uniforms = {
      projection: gl.getUniformLocation(program, "uProjection"),
      modelView: gl.getUniformLocation(program, "uModelView"),
      baseColor: gl.getUniformLocation(program, "uBaseColor"),
      texture: gl.getUniformLocation(program, "uTexture"),
    };
    gl.useProgram(program);
    gl.uniform1i(uniforms.texture, 0);
    const weapons = await Promise.all(
      weaponAssets.map((asset) => loadWeapon(gl, asset, program, uniforms)),
    );
    let demon = null;
    try {
      demon = await loadWeapon(gl, enemyAsset, program, uniforms);
    } catch (error) {
      if (onEnemyModelError) onEnemyModelError(error);
      else console.error("Could not load the demon model; using block enemies instead.", error);
    }
    let selectedIndex = 0;

    return {
      select(index) {
        if (!Number.isInteger(index) || index < 0 || index >= weapons.length) {
          throw new RangeError(`Unknown weapon selection: ${index}`);
        }
        selectedIndex = index;
      },
      renderEnemies(projection, view, enemies) {
        if (!demon) return false;
        gl.useProgram(program);
        gl.activeTexture(gl.TEXTURE0);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        for (const enemy of enemies) {
          if (!enemy.alive) continue;
          const scale = (enemy.halfY * 2) / demon.size[1];
          const model = multiplyMatrices(
            translationMatrix(enemy.x, enemy.centerY, enemy.z),
            multiplyMatrices(
              rotationYMatrix(enemy.yaw),
              multiplyMatrices(
                scaleMatrix(scale),
                translationMatrix(...demon.center.map((value) => -value)),
              ),
            ),
          );
          demon.draw(projection, multiplyMatrices(view, model));
        }
        return true;
      },
      render(projection) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.useProgram(program);
        gl.activeTexture(gl.TEXTURE0);
        weapons[selectedIndex].draw(projection);
      },
    };
  };
})();
