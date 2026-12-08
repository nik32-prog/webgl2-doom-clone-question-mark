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
      setQualitySettings() {},
      selectWeapon() {},
      shoot() {},
      loadAssets: async () => ({ loaded: 0, total: 0, failed: 0 }),
      preloadAssets() {},
    };
    return;
  }

  const {
    vertexShaderSource,
    fragmentShaderSource,
    skyVertexShaderSource,
    skyFragmentShaderSource,
    rainVertexShaderSource,
    rainFragmentShaderSource
  } = window.sceneShaderSources;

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

  function createProgram(vertexSource = vertexShaderSource, fragmentSource = fragmentShaderSource) {
    const program = gl.createProgram();
    if (!program) throw new Error("Could not allocate a WebGL program.");

    const vertexShader = compileShader(gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = compileShader(gl.FRAGMENT_SHADER, fragmentSource);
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

  const {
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
  } = window.sceneGeometry;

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
  let footstepDistance = 0;

  try {
    const program = createProgram();
    const skyProgram = createProgram(skyVertexShaderSource, skyFragmentShaderSource);
    const rainProgram = createProgram(rainVertexShaderSource, rainFragmentShaderSource);
    const vertexArray = gl.createVertexArray();
    const buffer = gl.createBuffer();
    const enemyVertexArray = gl.createVertexArray();
    const enemyBuffer = gl.createBuffer();
    const skyVertexArray = gl.createVertexArray();
    const rainVertexArray = gl.createVertexArray();
    const rainBuffer = gl.createBuffer();
    if (
      !vertexArray || !buffer || !enemyVertexArray || !enemyBuffer
      || !skyVertexArray || !rainVertexArray || !rainBuffer
    ) {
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

    gl.bindVertexArray(rainVertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, rainBuffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 3 * Float32Array.BYTES_PER_ELEMENT, 0);

    gl.useProgram(program);
    const projectionLocation = gl.getUniformLocation(program, "uProjection");
    const viewLocation = gl.getUniformLocation(program, "uView");
    const specularEnabledLocation = gl.getUniformLocation(program, "uSpecularEnabled");
    const parallaxEnabledLocation = gl.getUniformLocation(program, "uParallaxEnabled");
    const pointLightsEnabledLocation = gl.getUniformLocation(program, "uPointLightsEnabled");
    const ambientLightsEnabledLocation = gl.getUniformLocation(program, "uAmbientLightsEnabled");
    const parallaxStepsLocation = gl.getUniformLocation(program, "uParallaxSteps");
    const specularStrengthLocation = gl.getUniformLocation(program, "uSpecularStrength");
    gl.uniform3f(gl.getUniformLocation(program, "uSkyAmbient"), 1, 1, 1);
    gl.uniform3f(gl.getUniformLocation(program, "uGroundAmbient"), 0.5, 0.5, 0.5);
    const cameraPositionLocation = gl.getUniformLocation(program, "uCameraPosition");
    const skyForwardLocation = gl.getUniformLocation(skyProgram, "uSkyForward");
    const skyRightLocation = gl.getUniformLocation(skyProgram, "uSkyRight");
    const skyUpLocation = gl.getUniformLocation(skyProgram, "uSkyUp");
    const skyAspectLocation = gl.getUniformLocation(skyProgram, "uSkyAspect");
    const skyTanHalfFovLocation = gl.getUniformLocation(skyProgram, "uSkyTanHalfFov");
    const rainProjectionLocation = gl.getUniformLocation(rainProgram, "uProjection");
    const rainViewLocation = gl.getUniformLocation(rainProgram, "uView");
    const diffuseTexture = gl.createTexture();
    const displacementTexture = gl.createTexture();
    const normalTexture = gl.createTexture();
    const roughnessTexture = gl.createTexture();
    const wallDiffuseTexture = gl.createTexture();
    const wallNormalTexture = gl.createTexture();
    const wallArmTexture = gl.createTexture();
    const skyTexture = gl.createTexture();
    if (
      !diffuseTexture || !displacementTexture || !normalTexture || !roughnessTexture
      || !wallDiffuseTexture || !wallNormalTexture || !wallArmTexture || !skyTexture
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
    initializeTexture(skyTexture, [8, 8, 12, 255]);
    gl.bindTexture(gl.TEXTURE_2D, skyTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, "uDiffuseTexture"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "uDisplacementTexture"), 1);
    gl.uniform1i(gl.getUniformLocation(program, "uNormalTexture"), 2);
    gl.uniform1i(gl.getUniformLocation(program, "uRoughnessTexture"), 3);
    gl.uniform1i(gl.getUniformLocation(program, "uWallDiffuseTexture"), 4);
    gl.uniform1i(gl.getUniformLocation(program, "uWallNormalTexture"), 5);
    gl.uniform1i(gl.getUniformLocation(program, "uWallArmTexture"), 6);
    gl.useProgram(skyProgram);
    gl.uniform1i(gl.getUniformLocation(skyProgram, "uSkyTexture"), 7);
    gl.useProgram(program);
    gl.uniform3fv(gl.getUniformLocation(program, "uLightPositions[0]"), new Float32Array([
      -3, 5, -2.5,
      3, 5, -6,
      -10, 6, -8,
      10, 6, -14,
      -10, 6, -23,
      10, 6, -27,
    ]));
    gl.uniform3fv(gl.getUniformLocation(program, "uLightColors[0]"), new Float32Array([
      1.7, 1.7, 1.7,
      1.7, 1.7, 1.7,
      1.7, 1.7, 1.7,
      1.7, 1.7, 1.7,
      1.7, 1.7, 1.7,
      1.7, 1.7, 1.7,
    ]));
    gl.uniform1i(specularEnabledLocation, 1);
    gl.uniform1i(parallaxEnabledLocation, 1);
    gl.uniform1i(pointLightsEnabledLocation, 1);
    gl.uniform1i(ambientLightsEnabledLocation, 1);
    gl.uniform1i(parallaxStepsLocation, 12);
    gl.uniform1f(specularStrengthLocation, 0.3);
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
    const rainDrops = Array.from({ length: 450 }, createRainDrop);

    function createRainDrop() {
      return {
        x: Math.max(roomBounds.left + 0.1, Math.min(
          roomBounds.right - 0.1,
          player.x + (Math.random() - 0.5) * 24,
        )),
        y: player.centerY + 2 + Math.random() * 10,
        z: Math.max(roomBounds.back + 0.1, Math.min(
          roomBounds.front - 0.1,
          player.z + (Math.random() - 0.5) * 28,
        )),
        speed: 14 + Math.random() * 8,
        length: 0.55 + Math.random() * 0.9,
      };
    }

    function updateRain(deltaTime) {
      for (let index = 0; index < rainDrops.length; index += 1) {
        const drop = rainDrops[index];
        drop.x += 0.35 * deltaTime;
        drop.y -= drop.speed * deltaTime;
        drop.z += 0.7 * deltaTime;
        if (
          drop.y <= terrainHeightAt(drop.z)
          || drop.x >= roomBounds.right || drop.z >= roomBounds.front
        ) {
          rainDrops[index] = createRainDrop();
        }
      }
    }

    function setQualitySettings(settings) {
      if (!settings || typeof settings !== "object") {
        throw new TypeError("Quality settings must be an object.");
      }
      for (const key of ["specular", "parallax", "pointLights", "ambientLights"]) {
        if (typeof settings[key] !== "boolean") {
          throw new TypeError(`Quality setting "${key}" must be a boolean.`);
        }
      }
      if (!Number.isInteger(settings.parallaxSteps) || settings.parallaxSteps < 4 || settings.parallaxSteps > 16) {
        throw new RangeError("Parallax steps must be an integer from 4 to 16.");
      }
      if (!Number.isFinite(settings.specularStrength) || settings.specularStrength < 0 || settings.specularStrength > 1) {
        throw new RangeError("Specular strength must be between 0 and 1.");
      }
      gl.useProgram(program);
      gl.uniform1i(specularEnabledLocation, Number(settings.specular));
      gl.uniform1i(parallaxEnabledLocation, Number(settings.parallax));
      gl.uniform1i(pointLightsEnabledLocation, Number(settings.pointLights));
      gl.uniform1i(ambientLightsEnabledLocation, Number(settings.ambientLights));
      gl.uniform1i(parallaxStepsLocation, settings.parallaxSteps);
      gl.uniform1f(specularStrengthLocation, settings.specularStrength);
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
      window.menuAudio.playDemonHit();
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
      const previousX = player.x;
      const previousZ = player.z;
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
      const movementDistance = Math.hypot(player.x - previousX, player.z - previousZ);
      const isGrounded = player.velocityY === 0
        && Math.abs(player.centerY - playerHalfHeight - terrainHeightAt(player.z)) < 0.12;
      if (isGrounded) {
        footstepDistance += movementDistance;
        if (footstepDistance >= 2.4) {
          window.menuAudio.playFootstep();
          footstepDistance %= 2.4;
        }
      } else {
        footstepDistance = 0;
      }
      updateEnemies(deltaTime);
      updateBullets(deltaTime);
      updateBloodParticles(deltaTime);
      updateRain(deltaTime);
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
      footstepDistance = 0;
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
      const skyForward = normalize([
        target[0] - eye[0],
        target[1] - eye[1],
        target[2] - eye[2],
      ]);
      const skyRight = normalize(cross(skyForward, [0, 1, 0]));
      const skyUp = cross(skyRight, skyForward);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.useProgram(skyProgram);
      gl.uniform3fv(skyForwardLocation, skyForward);
      gl.uniform3fv(skyRightLocation, skyRight);
      gl.uniform3fv(skyUpLocation, skyUp);
      gl.uniform1f(skyAspectLocation, width / height);
      gl.uniform1f(skyTanHalfFovLocation, Math.tan(Math.PI / 6));
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, skyTexture);
      gl.bindVertexArray(skyVertexArray);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);

      gl.useProgram(program);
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

      const rainVertices = new Float32Array(rainDrops.length * 6);
      for (let index = 0; index < rainDrops.length; index += 1) {
        const drop = rainDrops[index];
        const offset = index * 6;
        rainVertices[offset] = drop.x;
        rainVertices[offset + 1] = drop.y;
        rainVertices[offset + 2] = drop.z;
        rainVertices[offset + 3] = drop.x - 0.02;
        rainVertices[offset + 4] = drop.y - drop.length;
        rainVertices[offset + 5] = drop.z - 0.04;
      }
      gl.useProgram(rainProgram);
      gl.uniformMatrix4fv(rainProjectionLocation, false, projection);
      gl.uniformMatrix4fv(rainViewLocation, false, view);
      gl.bindVertexArray(rainVertexArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, rainBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, rainVertices, gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawArrays(gl.LINES, 0, rainVertices.length / 3);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      weaponRenderer?.render(projection);
    }

    let assetLoadingPromise = null;
    let gameLoadingRequested = false;
    let loadedAssetCount = 0;
    let failedAssetCount = 0;
    let assetProgressCallback = null;
    let scheduledAssetWork = null;
    let scheduledAssetWorkType = null;

    function scheduleAssetWork(callback) {
      if (gameLoadingRequested) {
        scheduledAssetWorkType = "animation";
        scheduledAssetWork = requestAnimationFrame(() => {
          scheduledAssetWork = null;
          scheduledAssetWorkType = null;
          callback();
        });
      } else if (typeof window.requestIdleCallback === "function") {
        scheduledAssetWorkType = "idle";
        scheduledAssetWork = window.requestIdleCallback(() => {
          scheduledAssetWork = null;
          scheduledAssetWorkType = null;
          callback();
        });
      } else {
        scheduledAssetWorkType = "timeout";
        scheduledAssetWork = window.setTimeout(() => {
          scheduledAssetWork = null;
          scheduledAssetWorkType = null;
          callback();
        }, 200);
      }
    }

    function reprioritizeAssetWork(forGame) {
      gameLoadingRequested = forGame;
      if (scheduledAssetWork === null) return;
      if (scheduledAssetWorkType === "idle" && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(scheduledAssetWork);
      } else if (scheduledAssetWorkType === "animation") {
        cancelAnimationFrame(scheduledAssetWork);
      } else if (scheduledAssetWorkType === "timeout") {
        window.clearTimeout(scheduledAssetWork);
      }
      scheduledAssetWork = null;
      scheduledAssetWorkType = null;
      scheduleNextAsset();
    }

    function scheduleIdleUpload(callback) {
      if (gameLoadingRequested) {
        requestAnimationFrame(callback);
      } else if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(callback);
      } else {
        window.setTimeout(callback, 100);
      }
    }

    function loadMaterialTexture(texture, path, internalFormat) {
      return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          scheduleIdleUpload(() => {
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
          });
        };
        image.onerror = () => reject(new Error(`Could not load room material: ${path}`));
        image.decoding = "async";
        image.fetchPriority = "low";
        image.src = path;
      });
    }

    function loadSkyTexture(path) {
      return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          scheduleIdleUpload(() => {
            const previousFlipY = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
            gl.bindTexture(gl.TEXTURE_2D, skyTexture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.SRGB8_ALPHA8,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              image,
            );
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, previousFlipY);
            gl.generateMipmap(gl.TEXTURE_2D);
            resolve();
          });
        };
        image.onerror = () => reject(new Error(`Could not load sky texture: ${path}`));
        image.decoding = "async";
        image.fetchPriority = "low";
        image.src = path;
      });
    }

    const assetTasks = [
      {
        load: () => loadMaterialTexture(diffuseTexture, "img/forest_ground_04_diff_1k.jpg", gl.SRGB8_ALPHA8),
        error: "A floor texture could not be loaded.",
      },
      {
        load: () => loadMaterialTexture(displacementTexture, "img/forest_ground_04_disp_1k.png", gl.RGBA8),
        error: "A floor texture could not be loaded.",
      },
      {
        load: () => loadMaterialTexture(normalTexture, "img/forest_ground_04_nor_gl_1k.png", gl.RGBA8),
        error: "A floor texture could not be loaded.",
      },
      {
        load: () => loadMaterialTexture(roughnessTexture, "img/forest_ground_04_rough_1k.png", gl.RGBA8),
        error: "A floor texture could not be loaded.",
      },
      {
        load: () => loadMaterialTexture(wallDiffuseTexture, "img/dark_rock_diff_1k.jpg", gl.SRGB8_ALPHA8),
        error: "A wall texture could not be loaded.",
      },
      {
        load: () => loadMaterialTexture(wallNormalTexture, "img/dark_rock_nor_gl_1k.jpg", gl.RGBA8),
        error: "A wall texture could not be loaded.",
      },
      {
        load: () => loadMaterialTexture(wallArmTexture, "img/dark_rock_arm_1k.jpg", gl.RGBA8),
        error: "A wall texture could not be loaded.",
      },
      {
        load: () => loadSkyTexture("img/doom_sky03.png"),
        error: "The sky texture could not be loaded.",
      },
      {
        load: () => window.createWeaponRenderer(gl, (error) => {
          showError("The demon model could not be loaded; block enemies are shown instead.", error);
        }, () => new Promise((resolve) => scheduleIdleUpload(resolve))).then((renderer) => {
          weaponRenderer = renderer;
          weaponRenderer.select(selectedWeapon);
          render();
        }),
        error: "The weapon models could not be loaded.",
      },
    ];

    function reportAssetProgress() {
      if (assetProgressCallback) {
        assetProgressCallback(loadedAssetCount, assetTasks.length, failedAssetCount);
      }
    }

    function scheduleNextAsset() {
      if (loadedAssetCount >= assetTasks.length) return;
      scheduleAssetWork(() => {
        const task = assetTasks[loadedAssetCount];
        Promise.resolve()
          .then(task.load)
          .then(render)
          .catch((error) => {
            failedAssetCount += 1;
            showError(task.error, error);
          })
          .finally(() => {
            loadedAssetCount += 1;
            reportAssetProgress();
            if (loadedAssetCount === assetTasks.length) {
              resolveAssetLoading({
                loaded: loadedAssetCount - failedAssetCount,
                total: assetTasks.length,
                failed: failedAssetCount,
              });
            } else {
              scheduleNextAsset();
            }
          });
      });
    }

    let resolveAssetLoading;

    function loadAssets(onProgress) {
      assetProgressCallback = onProgress || assetProgressCallback;
      reprioritizeAssetWork(true);
      if (!assetLoadingPromise) {
        assetLoadingPromise = new Promise((resolve) => {
          resolveAssetLoading = resolve;
          reportAssetProgress();
          scheduleNextAsset();
        });
      } else {
        reportAssetProgress();
      }
      return assetLoadingPromise;
    }

    function preloadAssets() {
      if (loadedAssetCount >= assetTasks.length) return;
      reprioritizeAssetWork(false);
      if (!assetLoadingPromise) {
        assetLoadingPromise = new Promise((resolve) => {
          resolveAssetLoading = resolve;
          scheduleNextAsset();
        });
      }
    }

    window.roomScene = {
      render,
      turn,
      control,
      reset,
      setQualitySettings,
      selectWeapon,
      shoot,
      loadAssets,
      preloadAssets,
    };
    window.addEventListener("resize", render);
    render();
  } catch (error) {
    showError("The WebGL2 room could not be initialized.", error);
    window.roomScene = {
      render() {},
      turn() {},
      control() {},
      reset() {},
      setQualitySettings() {},
      selectWeapon() {},
      shoot() {},
      loadAssets: async () => ({ loaded: 0, total: 0, failed: 0 }),
      preloadAssets() {},
    };
  }
})();
