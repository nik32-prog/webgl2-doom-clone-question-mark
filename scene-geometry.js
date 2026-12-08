(() => {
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

  window.sceneGeometry = {
    roomBounds,
    playerHalfWidth,
    playerHalfHeight,
    playerEyeOffset,
    terrainHeightAt,
    addBox,
    addOrientedBox,
    createRoomVertices,
    perspective,
    normalize,
    rayBoxDistance,
    cross,
    dot,
    lookAt
  };
})();
