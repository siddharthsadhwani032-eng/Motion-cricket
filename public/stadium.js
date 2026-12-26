/**
 * MOTION CRICKET 3D — Ultra-Realistic Stadium Environment Builder
 * Multi-tier seating bowl, cantilever roof, 4 floodlight towers, instanced animated crowd,
 * sight screens, LED ad boards, detailed 22-yard pitch, stumps & dislodging bails.
 */
(function (global) {
  'use strict';

  class StadiumBuilder {
    constructor(THREE, scene, graphicsQuality = 'high') {
      this.THREE = THREE;
      this.scene = scene;
      this.quality = graphicsQuality;
      this.timeOfDay = 'night';
      this.crowdMesh = null;
      this.crowdData = [];
      this.crowdExcitement = 0;
      this.batterStumps = [];
      this.batterBails = [];
      this.bowlerStumps = [];
      this.skyMesh = null;
      this.dirLight = null;
      this.hemiLight = null;
      this.floodLights = [];
      this.adTexture = null;
      this.stumpPhysicsActive = false;
      this.bailVelocities = [];
      this.build();
    }

    build() {
      const THREE = this.THREE;
      const T = global.MC_TEXTURES;
      const P = global.MC_CONSTANTS.PITCH;
      const preset = global.MC_CONSTANTS.GRAPHICS_PRESETS[this.quality] || global.MC_CONSTANTS.GRAPHICS_PRESETS.high;

      // Sky Dome
      const skyGeo = new THREE.SphereGeometry(260, 24, 16);
      const skyMat = new THREE.MeshBasicMaterial({
        map: T.createSkyTexture(THREE, this.timeOfDay),
        side: THREE.BackSide,
        depthWrite: false,
      });
      this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
      this.scene.add(this.skyMesh);

      // Lighting rig
      this.hemiLight = new THREE.HemisphereLight(0xcce4ff, 0x1e3a1e, 0.55);
      this.scene.add(this.hemiLight);

      this.dirLight = new THREE.DirectionalLight(0xffffff, 1.35);
      this.dirLight.position.set(42, 68, -32);
      this.dirLight.castShadow = preset.shadows;
      this.dirLight.shadow.mapSize.width = preset.shadowMapSize;
      this.dirLight.shadow.mapSize.height = preset.shadowMapSize;
      this.dirLight.shadow.camera.near = 10;
      this.dirLight.shadow.camera.far = 175;
      const s = 42;
      this.dirLight.shadow.camera.left = -s;
      this.dirLight.shadow.camera.right = s;
      this.dirLight.shadow.camera.top = s;
      this.dirLight.shadow.camera.bottom = -s;
      this.dirLight.shadow.bias = -0.0005;
      this.scene.add(this.dirLight);

      // Outfield Grass
      const grassTex = T.createGrassTextures(THREE);
      const outfieldGeo = new THREE.CircleGeometry(P.boundaryRadius + 9, 72);
      const outfieldMat = new THREE.MeshStandardMaterial({
        map: grassTex.map,
        bumpMap: grassTex.bumpMap,
        bumpScale: 0.06,
        roughness: 0.88,
        metalness: 0.02,
      });
      const outfield = new THREE.Mesh(outfieldGeo, outfieldMat);
      outfield.rotation.x = -Math.PI / 2;
      outfield.receiveShadow = true;
      this.scene.add(outfield);

      // 30-yard fielding circle white dashed ring
      const innerCircleGeo = new THREE.RingGeometry(27.35, 27.55, 64);
      const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.62, side: THREE.DoubleSide });
      const innerCircle = new THREE.Mesh(innerCircleGeo, whiteLineMat);
      innerCircle.rotation.x = -Math.PI / 2;
      innerCircle.position.y = 0.012;
      this.scene.add(innerCircle);

      // Boundary Rope
      const ropeGeo = new THREE.TorusGeometry(P.boundaryRadius, 0.11, 8, 96);
      const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
      const rope = new THREE.Mesh(ropeGeo, ropeMat);
      rope.rotation.x = Math.PI / 2;
      rope.position.y = 0.1;
      this.scene.add(rope);

      // Central 22-yard cricket pitch
      const pitchGeo = new THREE.PlaneGeometry(P.width, P.length + 3.8);
      const pitchMat = new THREE.MeshStandardMaterial({
        map: T.createPitchTexture(THREE),
        roughness: 0.92,
        metalness: 0.0,
      });
      const pitch = new THREE.Mesh(pitchGeo, pitchMat);
      pitch.rotation.x = -Math.PI / 2;
      pitch.position.y = 0.015;
      pitch.receiveShadow = true;
      this.scene.add(pitch);

      // Wickets & Bails (both ends)
      this._buildStumps(P.batterStumpZ, true);
      this._buildStumps(P.bowlerStumpZ, false);

      // Advertising Perimeter Boards
      this.adTexture = T.createAdBoardTexture(THREE);
      const adGeo = new THREE.CylinderGeometry(P.boundaryRadius + 3.2, P.boundaryRadius + 3.2, 1.45, 72, 1, true);
      const adMat = new THREE.MeshStandardMaterial({
        map: this.adTexture,
        emissiveMap: this.adTexture,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.32,
        side: THREE.BackSide,
        roughness: 0.4,
      });
      const adWall = new THREE.Mesh(adGeo, adMat);
      adWall.position.y = 0.72;
      this.scene.add(adWall);

      // Dual Sight Screens behind each bowler's end
      const screenMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });
      [-55.5, 55.5].forEach((zPos) => {
        const screen = new THREE.Mesh(new THREE.BoxGeometry(16, 6.2, 0.4), screenMat);
        screen.position.set(0, 3.1, zPos);
        this.scene.add(screen);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(16.6, 6.6, 0.25), frameMat);
        frame.position.set(0, 3.1, zPos + (zPos < 0 ? -0.22 : 0.22));
        this.scene.add(frame);
      });

      // Multi-Tier Stadium Seating Bowls & Roof
      const standMat1 = new THREE.MeshStandardMaterial({ color: 0x172033, roughness: 0.85 });
      const standMat2 = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82 });
      const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(78, 60.5, 13, 64, 1, true), standMat1);
      tier1.material.side = THREE.BackSide;
      tier1.position.y = 6.5;
      this.scene.add(tier1);

      const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(94, 77.5, 14, 64, 1, true), standMat2);
      tier2.material.side = THREE.BackSide;
      tier2.position.y = 19.5;
      this.scene.add(tier2);

      // Fascia LED ring between tiers
      const fascia = new THREE.Mesh(
        new THREE.CylinderGeometry(77.4, 77.4, 1.6, 64, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x0284c7, side: THREE.BackSide })
      );
      fascia.position.y = 13.0;
      this.scene.add(fascia);

      // Cantilever stadium roof ring
      const roof = new THREE.Mesh(
        new THREE.RingGeometry(64, 99, 64),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide })
      );
      roof.rotation.x = Math.PI / 2;
      roof.position.y = 26.8;
      this.scene.add(roof);

      // 4 Iconic Floodlight Towers
      const towerPositions = [
        [62, 62], [-62, 62], [62, -62], [-62, -62],
      ];
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35 });
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xfefce8 });
      towerPositions.forEach(([tx, tz]) => {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.4, 48, 8), poleMat);
        pole.position.set(tx, 24, tz);
        this.scene.add(pole);

        const head = new THREE.Group();
        head.position.set(tx, 48, tz);
        head.lookAt(0, 0, 0);
        const panel = new THREE.Mesh(new THREE.BoxGeometry(10, 5.5, 1.0), lampMat);
        head.add(panel);
        this.scene.add(head);

        const spot = new THREE.PointLight(0xfff7dc, 0.9, 180, 1.2);
        spot.position.set(tx * 0.92, 46, tz * 0.92);
        this.scene.add(spot);
        this.floodLights.push(spot);
      });

      // Instanced Animated Crowd
      this._buildCrowd(preset.crowdCount);

      // Apply initial time-of-day mood
      this.setTimeOfDay(this.timeOfDay);
    }

    _buildStumps(zPos, isBatterEnd) {
      const THREE = this.THREE;
      const P = global.MC_CONSTANTS.PITCH;
      const woodMat = new THREE.MeshStandardMaterial({ color: 0xe6c78c, roughness: 0.55 });
      const bailMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });
      const stumpRadius = 0.019;
      const xs = [-P.stumpWidth * 0.42, 0, P.stumpWidth * 0.42];
      const list = [];

      xs.forEach((x) => {
        const stump = new THREE.Mesh(new THREE.CylinderGeometry(stumpRadius, stumpRadius, P.stumpHeight, 10), woodMat);
        stump.position.set(x, P.stumpHeight / 2, zPos);
        stump.castShadow = true;
        stump.userData = { basePos: stump.position.clone(), baseRot: stump.rotation.clone() };
        this.scene.add(stump);
        list.push(stump);
      });

      if (isBatterEnd) {
        this.batterStumps = list;
        this.batterBails = [];
        [-P.stumpWidth * 0.21, P.stumpWidth * 0.21].forEach((bx) => {
          const bail = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, P.stumpWidth * 0.41, 8), bailMat);
          bail.rotation.z = Math.PI / 2;
          bail.position.set(bx, P.stumpHeight + 0.012, zPos);
          bail.userData = { basePos: bail.position.clone(), baseRot: bail.rotation.clone() };
          this.scene.add(bail);
          this.batterBails.push(bail);
        });
      } else {
        this.bowlerStumps = list;
      }
    }

    dislodgeBatterStumps() {
      if (this.stumpPhysicsActive) return;
      this.stumpPhysicsActive = true;
      this.bailVelocities = this.batterBails.map(() => ({
        v: new this.THREE.Vector3((Math.random() - 0.5) * 3.2, 2.8 + Math.random() * 1.5, 2.6 + Math.random() * 2.5),
        rv: new this.THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14),
      }));
      // Tilt middle & off stump
      if (this.batterStumps[1]) {
        this.batterStumps[1].rotation.x = 0.65;
        this.batterStumps[1].position.z += 0.2;
      }
      if (this.batterStumps[2]) {
        this.batterStumps[2].rotation.z = -0.35;
        this.batterStumps[2].rotation.x = 0.35;
      }
    }

    resetStumps() {
      this.stumpPhysicsActive = false;
      this.batterStumps.forEach((s) => {
        s.position.copy(s.userData.basePos);
        s.rotation.copy(s.userData.baseRot);
      });
      this.batterBails.forEach((b) => {
        b.position.copy(b.userData.basePos);
        b.rotation.copy(b.userData.baseRot);
      });
    }

    _buildCrowd(count) {
      const THREE = this.THREE;
      if (this.crowdMesh) {
        this.scene.remove(this.crowdMesh);
        this.crowdMesh.geometry.dispose();
        this.crowdMesh.material.dispose();
      }
      const geo = new THREE.BoxGeometry(0.65, 1.15, 0.55);
      const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      this.crowdMesh = new THREE.InstancedMesh(geo, mat, count);
      this.crowdData = [];

      const palette = [0x1d4ed8, 0xfacc15, 0xe11d48, 0xf8fafc, 0x10b981, 0xf97316, 0x8b5cf6, 0x0ea5e9];
      const dummy = new THREE.Object3D();
      const color = new THREE.Color();

      for (let i = 0; i < count; i++) {
        const tier = Math.random() > 0.45 ? 1 : 0;
        const angle = Math.random() * Math.PI * 2;
        const row = Math.random();
        const radius = tier === 0 ? 61.5 + row * 14.5 : 78.5 + row * 13.5;
        const y = tier === 0 ? 1.8 + row * 10.5 : 14.5 + row * 11.2;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        const phase = Math.random() * Math.PI * 2;

        dummy.position.set(x, y, z);
        dummy.lookAt(0, y, 0);
        dummy.scale.set(0.85 + Math.random() * 0.35, 0.85 + Math.random() * 0.38, 1);
        dummy.updateMatrix();
        this.crowdMesh.setMatrixAt(i, dummy.matrix);

        color.setHex(palette[Math.floor(Math.random() * palette.length)]);
        this.crowdMesh.setColorAt(i, color);
        this.crowdData.push({ x, y, z, phase, scaleY: dummy.scale.y });
      }
      this.crowdMesh.instanceMatrix.needsUpdate = true;
      if (this.crowdMesh.instanceColor) this.crowdMesh.instanceColor.needsUpdate = true;
      this.scene.add(this.crowdMesh);
    }

    triggerCrowdExcitement(level = 0.8) {
      this.crowdExcitement = Math.max(this.crowdExcitement, level);
    }

    setTimeOfDay(mode = 'night') {
      this.timeOfDay = mode;
      const preset = global.MC_CONSTANTS.GRAPHICS_PRESETS[this.quality] || global.MC_CONSTANTS.GRAPHICS_PRESETS.high;
      if (this.skyMesh) {
        this.skyMesh.material.map = global.MC_TEXTURES.createSkyTexture(this.THREE, mode);
        this.skyMesh.material.needsUpdate = true;
      }
      if (mode === 'day') {
        this.hemiLight.intensity = 1.05;
        this.dirLight.intensity = 1.9;
        this.dirLight.color.setHex(0xfffbeb);
        this.floodLights.forEach((l) => (l.intensity = 0.15));
        this.scene.fog = new this.THREE.FogExp2(0xbadcfb, preset.fogDensity * 0.7);
      } else if (mode === 'evening') {
        this.hemiLight.intensity = 0.72;
        this.dirLight.intensity = 1.45;
        this.dirLight.color.setHex(0xffb36b);
        this.floodLights.forEach((l) => (l.intensity = 0.85));
        this.scene.fog = new this.THREE.FogExp2(0x613850, preset.fogDensity);
      } else {
        this.hemiLight.intensity = 0.58;
        this.dirLight.intensity = 1.25;
        this.dirLight.color.setHex(0xe0efff);
        this.floodLights.forEach((l) => (l.intensity = 1.35));
        this.scene.fog = new this.THREE.FogExp2(0x0b1636, preset.fogDensity);
      }
    }

    update(dt, elapsed) {
      // Subtle LED ad board scroll
      if (this.adTexture) {
        this.adTexture.offset.x += dt * 0.015;
      }

      // Dislodged bails physics
      if (this.stumpPhysicsActive) {
        this.batterBails.forEach((bail, idx) => {
          const bv = this.bailVelocities[idx];
          if (!bv) return;
          bv.v.y -= 9.81 * dt;
          bail.position.addScaledVector(bv.v, dt);
          bail.rotation.x += bv.rv.x * dt;
          bail.rotation.y += bv.rv.y * dt;
          bail.rotation.z += bv.rv.z * dt;
          if (bail.position.y < 0.02) {
            bail.position.y = 0.02;
            bv.v.multiplyScalar(0.35);
            bv.v.y = Math.abs(bv.v.y) * 0.2;
            bv.rv.multiplyScalar(0.6);
          }
        });
      }

      // Animate instanced crowd bounce
      if (this.crowdMesh && this.crowdData.length > 0) {
        this.crowdExcitement = Math.max(0, this.crowdExcitement - dt * 0.28);
        if (this.crowdExcitement > 0.03 || Math.floor(elapsed * 20) % 2 === 0) {
          const amp = 0.08 + this.crowdExcitement * 0.55;
          const speed = 3.2 + this.crowdExcitement * 7.5;
          const dummy = new this.THREE.Object3D();
          const step = this.crowdExcitement > 0.15 ? 1 : 4;
          for (let i = 0; i < this.crowdData.length; i += step) {
            const d = this.crowdData[i];
            const bounce = Math.max(0, Math.sin(elapsed * speed + d.phase)) * amp;
            dummy.position.set(d.x, d.y + bounce, d.z);
            dummy.lookAt(0, d.y, 0);
            dummy.scale.set(0.95, d.scaleY, 1);
            dummy.updateMatrix();
            this.crowdMesh.setMatrixAt(i, dummy.matrix);
          }
          this.crowdMesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
  }

  global.MC_STADIUM = StadiumBuilder;
})(window);
