(() => {
  const {
    createProgram,
    loadWeapon,
    multiplyMatrices,
    translationMatrix,
    scaleMatrix,
    rotationXMatrix,
    rotationYMatrix
  } = window.weaponModelLoader;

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
    url: "props/enemies/night-demon.glb",
    translation: [0, 0, 0],
    pitch: 0,
    yaw: 0,
    scale: 1,
    excludedNodes: [],
  };

  window.createWeaponRenderer = async (gl, onEnemyModelError, scheduleAssetWork = () => Promise.resolve()) => {
    const program = createProgram(gl);
    const uniforms = {
      projection: gl.getUniformLocation(program, "uProjection"),
      modelView: gl.getUniformLocation(program, "uModelView"),
      baseColor: gl.getUniformLocation(program, "uBaseColor"),
      texture: gl.getUniformLocation(program, "uTexture"),
    };
    gl.useProgram(program);
    gl.uniform1i(uniforms.texture, 0);
    const weapons = [];
    for (const asset of weaponAssets) {
      weapons.push(await loadWeapon(gl, asset, program, uniforms, scheduleAssetWork));
    }
    let demon = null;
    try {
      demon = await loadWeapon(gl, enemyAsset, program, uniforms, scheduleAssetWork);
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
