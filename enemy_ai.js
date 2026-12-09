window.updateEnemies = function (
  deltaTime,
  { enemies, player, spawnState, spawnInterval, spawnEnemy, terrainHeightAt, moveBody },
) {
  spawnState.elapsed += deltaTime;
  if (spawnState.elapsed >= spawnInterval) {
    spawnState.elapsed -= spawnInterval;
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
    enemy.yaw = Math.atan2(deltaX, deltaZ);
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
};