window.updateEnemies = function (
  deltaTime,
  {
    enemies,
    player,
    spawnState,
    spawnInterval,
    spawnEnemy,
    terrainHeightAt,
    moveBody,
  },
) {
  if (!Number.isFinite(deltaTime) || deltaTime <= 0) return;

  // Catch up after a slow frame, but avoid spawning too many at once.
  if (Number.isFinite(spawnInterval) && spawnInterval > 0) {
    spawnState.elapsed = (spawnState.elapsed ?? 0) + deltaTime;

    let spawned = 0;
    const maxSpawnsPerUpdate = 5;

    while (
      spawnState.elapsed >= spawnInterval &&
      spawned < maxSpawnsPerUpdate
    ) {
      spawnState.elapsed -= spawnInterval;
      spawnEnemy();
      spawned++;
    }
  }

  const stoppingDistance = 1.15;
  const separationDistance = 1.5;
  const separationWeight = 0.8;
  const turnSpeed = 8; // Radians per second.

  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];
    if (!enemy.alive) continue;

    enemy.hitTimer = Math.max(0, (enemy.hitTimer ?? 0) - deltaTime);
    enemy.centerY = terrainHeightAt(enemy.z) + enemy.halfY;

    const deltaX = player.x - enemy.x;
    const deltaZ = player.z - enemy.z;
    const distance = Math.hypot(deltaX, deltaZ);
    const maxMove = Math.max(0, enemy.speed) * deltaTime;

    let moveX = 0;
    let moveZ = 0;

    // Chase without overshooting the stopping distance.
    if (distance > stoppingDistance) {
      const chaseMove = Math.min(maxMove, distance - stoppingDistance);
      moveX = (deltaX / distance) * chaseMove;
      moveZ = (deltaZ / distance) * chaseMove;
    }

    // Push away from nearby enemies so they don't stack together.
    let separateX = 0;
    let separateZ = 0;

    for (let j = 0; j < enemies.length; j++) {
      const other = enemies[j];
      if (i === j || !other.alive) continue;

      let awayX = enemy.x - other.x;
      let awayZ = enemy.z - other.z;
      let apart = Math.hypot(awayX, awayZ);

      if (apart >= separationDistance) continue;

      // Give exactly overlapping enemies opposite directions.
      if (apart < 0.0001) {
        awayX = i < j ? -1 : 1;
        awayZ = 0;
        apart = 1;
      }

      const strength = Math.max(0, 1 - apart / separationDistance);
      separateX += (awayX / apart) * strength;
      separateZ += (awayZ / apart) * strength;
    }

    moveX += separateX * maxMove * separationWeight;
    moveZ += separateZ * maxMove * separationWeight;

    // Keep combined movement within the enemy's speed limit.
    const moveLength = Math.hypot(moveX, moveZ);
    if (moveLength > maxMove && moveLength > 0) {
      moveX = (moveX / moveLength) * maxMove;
      moveZ = (moveZ / moveLength) * maxMove;
    }

    // Face the movement direction, or the player when standing still.
    const targetYaw =
      Math.hypot(moveX, moveZ) > 0.0001
        ? Math.atan2(moveX, moveZ)
        : distance > 0.0001
          ? Math.atan2(deltaX, deltaZ)
          : enemy.yaw ?? 0;

    const currentYaw = Number.isFinite(enemy.yaw) ? enemy.yaw : targetYaw;
    const angleDifference = Math.atan2(
      Math.sin(targetYaw - currentYaw),
      Math.cos(targetYaw - currentYaw),
    );
    const maxTurn = turnSpeed * deltaTime;

    enemy.yaw =
      currentYaw + Math.max(-maxTurn, Math.min(maxTurn, angleDifference));

    if (Math.hypot(moveX, moveZ) > 0.0001) {
      moveBody(
        enemy,
        moveX,
        moveZ,
        enemy.yaw,
        enemy.halfX,
        enemy.halfY,
        enemy.halfZ,
        enemy,
      );

      enemy.centerY = terrainHeightAt(enemy.z) + enemy.halfY;
    }
  }
};