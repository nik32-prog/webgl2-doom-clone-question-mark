(() => {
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
    uniform bool uSpecularEnabled;
    uniform bool uParallaxEnabled;
    uniform bool uPointLightsEnabled;
    uniform bool uAmbientLightsEnabled;
    uniform int uParallaxSteps;
    uniform float uSpecularStrength;
    uniform sampler2D uDiffuseTexture;
    uniform sampler2D uDisplacementTexture;
    uniform sampler2D uNormalTexture;
    uniform sampler2D uRoughnessTexture;
    uniform sampler2D uWallDiffuseTexture;
    uniform sampler2D uWallNormalTexture;
    uniform sampler2D uWallArmTexture;
    uniform sampler2D uWallHeightTexture;
    out vec4 outColor;

    void main() {
      vec3 normal = normalize(vNormal);
      vec3 albedo = vColor;
      float roughness = 1.0;
      float metallic = 0.0;
      if (vTextured > 1.5) {
        vec2 wallUV = vTextureCoord;
        vec3 wallAlbedo = texture(uWallDiffuseTexture, wallUV).rgb;
        vec3 arm = texture(uWallArmTexture, wallUV).rgb;
        if (uParallaxEnabled) {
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
            float maximumLayers = float(uParallaxSteps);
            float layerCount = mix(
              maximumLayers,
              max(4.0, maximumLayers * 0.375),
              clamp(abs(tangentViewDirection.z), 0.0, 1.0)
            );
            float layerDepth = 1.0 / layerCount;
            vec2 uvStep = tangentViewDirection.xy
              / max(tangentViewDirection.z, 0.25) * 0.025 / layerCount;
            vec2 previousUV = wallUV;
            float layerPosition = 0.0;
            float sampledDepth = 1.0 - texture(uWallHeightTexture, wallUV).r;
            for (int layerIndex = 0; layerIndex < 16; layerIndex++) {
              if (float(layerIndex) >= layerCount || layerPosition >= sampledDepth) break;
              previousUV = wallUV;
              wallUV -= uvStep;
              layerPosition += layerDepth;
              sampledDepth = 1.0 - texture(uWallHeightTexture, wallUV).r;
            }
            float afterDepth = sampledDepth - layerPosition;
            float beforeDepth = 1.0 - texture(uWallHeightTexture, previousUV).r
              - layerPosition + layerDepth;
            float depthDifference = afterDepth - beforeDepth;
            float safeDepthDifference = abs(depthDifference) > 0.0001
              ? depthDifference
              : (depthDifference < 0.0 ? -0.0001 : 0.0001);
            float interpolation = clamp(afterDepth / safeDepthDifference, 0.0, 1.0);
            wallUV = mix(wallUV, previousUV, interpolation);
            wallAlbedo = texture(uWallDiffuseTexture, wallUV).rgb;
            arm = texture(uWallArmTexture, wallUV).rgb;
            vec3 mappedNormal = texture(uWallNormalTexture, wallUV).rgb * 2.0 - 1.0;
            mappedNormal.xy *= 2.0;
            normal = normalize(
              tangent * mappedNormal.x + bitangent * mappedNormal.y + normal * mappedNormal.z
            );
          }
        }
        albedo *= pow(wallAlbedo, vec3(0.72)) * 1.15;
        roughness = arm.g;
        metallic = arm.b;
      } else if (vTextured > 0.5) {
        albedo *= texture(uDiffuseTexture, vTextureCoord).rgb;
        roughness = texture(uRoughnessTexture, vTextureCoord).r;
        if (uParallaxEnabled) {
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
            float maximumLayers = float(uParallaxSteps);
            float layerCount = mix(
              maximumLayers,
              max(4.0, maximumLayers * 0.375),
              clamp(abs(tangentViewDirection.z), 0.0, 1.0)
            );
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
      }
      float hemisphere = clamp(normal.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 ambient = mix(uGroundAmbient, uSkyAmbient, hemisphere);
      vec3 pointLighting = vec3(0.0);
      roughness = mix(clamp(roughness, 0.04, 1.0), 0.12, 0.75);
      vec3 specularColor = mix(vec3(0.04), albedo, metallic);

      if (uPointLightsEnabled) {
        for (int i = 0; i < 6; i++) {
          vec3 toLight = uLightPositions[i] - vWorldPosition;
          float distanceToLight = length(toLight);
          vec3 lightDirection = normalize(toLight);
          float diffuse = max(dot(normal, lightDirection), 0.0);
          float attenuation = 1.0
            / (1.0 + 0.08 * distanceToLight + 0.025 * distanceToLight * distanceToLight);
          pointLighting += uLightColors[i] * diffuse * (1.0 - metallic) * attenuation * 3.4;
          if (uSpecularEnabled) {
            vec3 halfwayDirection = normalize(
              lightDirection + normalize(uCameraPosition - vWorldPosition)
            );
            float specular = pow(
              max(dot(normal, halfwayDirection), 0.0),
              mix(64.0, 4.0, roughness)
            );
            pointLighting += uLightColors[i] * specularColor * specular
              * uSpecularStrength * attenuation * 3.4;
          }
        }
      }

      vec3 lighting = vec3(0.06);
      if (uAmbientLightsEnabled) lighting += ambient;
      if (uPointLightsEnabled) lighting += pointLighting;
      outColor = vec4(albedo * lighting, 1.0);
    }
  `;

  const skyVertexShaderSource = `#version 300 es
    out vec2 vScreenPosition;

    void main() {
      const vec2 positions[3] = vec2[3](
        vec2(-1.0, -1.0),
        vec2(3.0, -1.0),
        vec2(-1.0, 3.0)
      );
      vScreenPosition = positions[gl_VertexID];
      gl_Position = vec4(vScreenPosition, 1.0, 1.0);
    }
  `;

  const skyFragmentShaderSource = `#version 300 es
    precision highp float;
    in vec2 vScreenPosition;
    uniform sampler2D uSkyTexture;
    uniform vec3 uSkyForward;
    uniform vec3 uSkyRight;
    uniform vec3 uSkyUp;
    uniform float uSkyAspect;
    uniform float uSkyTanHalfFov;
    out vec4 outColor;

    void main() {
      vec3 direction = normalize(
        uSkyForward
        + uSkyRight * (vScreenPosition.x * uSkyAspect * uSkyTanHalfFov)
        + uSkyUp * (vScreenPosition.y * uSkyTanHalfFov)
      );
      vec2 uv = vec2(
        atan(direction.x, -direction.z) / 6.28318530718 + 0.5,
        0.5 - asin(clamp(direction.y, -1.0, 1.0)) / 3.14159265359
      );
      vec3 skyColor = texture(uSkyTexture, uv).rgb;
      outColor = vec4(pow(skyColor, vec3(0.52)), 1.0);
    }
  `;

  const rainVertexShaderSource = `#version 300 es
    layout(location = 0) in vec3 aPosition;
    uniform mat4 uProjection;
    uniform mat4 uView;

    void main() {
      gl_Position = uProjection * uView * vec4(aPosition, 1.0);
    }
  `;

  const rainFragmentShaderSource = `#version 300 es
    precision mediump float;
    out vec4 outColor;

    void main() {
      outColor = vec4(0.68, 0.76, 0.86, 0.55);
    }
  `;

  window.sceneShaderSources = {
    vertexShaderSource,
    fragmentShaderSource,
    skyVertexShaderSource,
    skyFragmentShaderSource,
    rainVertexShaderSource,
    rainFragmentShaderSource
  };
})();