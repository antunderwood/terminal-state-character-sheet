// The 3D dice tray. It only shows dice: the Worker has already rolled, and every die lands on the value it
// is given. Loaded by the host script on the first roll, after dice-box-threejs (MIT, pinned copy beside this file).
(function () {
  var OWN = "#0498ff", ADDED = "#1ed010", MISHAP = "#ff1020";
  var MARGIN = { d6: 1.247, d8: 1.272, d10: 0.784, d12: 0.928 };
  function colours(c) {
    return { theme_customColorset: { name: c, foreground: c, background: "#000306", edge: c, outline: "none", texture: "none", material: "plastic" } };
  }
  // Numerals and edges light themselves; faces stay near black. A D10 shows 10, not 0, and 6 and 9 are underlined.
  function neon(box) {
    var factory = box.DiceFactory;
    var make = factory.createMaterials.bind(factory);
    factory.createMaterials = function () {
      var materials = make.apply(null, arguments);
      materials.forEach(function (m) {
        m.emissiveMap = m.map;
        m.emissive.set(0xffffff);
        m.emissiveIntensity = 1;
        m.bumpMap = null;
      });
      return materials;
    };
    // The library sizes a numeral as a share of its face's texture, and the faces map that texture at different
    // scales, so its numerals differ between die types. These margins make them all the same size.
    var drawText = factory.createTextMaterial.bind(factory);
    factory.createTextMaterial = function (die) {
      var args = Array.prototype.slice.call(arguments);
      args[4] = MARGIN[die.shape] || args[4];
      return drawText.apply(null, args);
    };
    ["d6", "d8", "d10", "d12"].forEach(function (type) {
      var die = factory.get(type);
      die.font = "Orbitron, sans-serif";
      die.labels = die.labels.map(function (l) { return l === "0" ? "10" : l === "6" || l === "9" ? l + "\u0332" : l; });
    });
    box.scene.traverse(function (light) {
      if (!light.isLight) return;
      light.color.set(0xffffff);
      if (light.groundColor) light.groundColor.set(0xffffff);
    });
  }
  // The library's notation with its results fixed: 1d8+2d10@3,7,10
  function notation(dice) {
    var bySize = {};
    dice.forEach(function (d) { (bySize[d.size] = bySize[d.size] || []).push(d.value); });
    var sizes = Object.keys(bySize);
    return sizes.map(function (s) { return bySize[s].length + "d" + s; }).join("+") + "@" + sizes.map(function (s) { return bySize[s].join(","); }).join(",");
  }
  function faceOf(mesh) { return mesh.getFaceValue().value || 10; }
  function redden(material) {
    var from = material.map.image;
    var canvas = document.createElement("canvas");
    canvas.width = from.width;
    canvas.height = from.height;
    var g = canvas.getContext("2d");
    g.drawImage(from, 0, 0);
    g.globalCompositeOperation = "color";
    g.fillStyle = MISHAP;
    g.fillRect(0, 0, canvas.width, canvas.height);
    var texture = material.map.clone();
    texture.image = canvas;
    texture.needsUpdate = true;
    material.map = material.emissiveMap = texture;
    material.emissiveIntensity = 2.4;
    material.needsUpdate = true;
  }

  window.TSDiceTray = {
    // selector: an element with a size. Rejects when WebGL is not available.
    create: async function (selector) {
      var box = new window["dice-box-threejs"].DiceBox(selector, Object.assign({
        sounds: false, shadows: false, theme_surface: "green-felt", theme_material: "plastic", strength: 1,
        gravity_multiplier: 500, light_intensity: 0.5, color_spotlight: 0xffffff, baseScale: 36,
      }, colours(OWN)));
      await box.initialize();
      neon(box);
      // The library works a throw out first, one step at a time, and swaps faces so the replay ends on the given
      // values. It stops resting dice after every step the first time but once a frame in the replay, so on a slow
      // frame a die could be knocked onto another face. This stops them after every step in both.
      var step = box.world.step.bind(box.world);
      box.world.step = function (dt) { step(dt); if (box.animstate === "throw") box.throwFinished(); };
      return {
        // dice: [{size, value, kind}]. Resolves when they have landed.
        roll: async function (dice) {
          var own = dice.filter(function (d) { return d.kind === "base"; });
          var added = dice.filter(function (d) { return d.kind !== "base"; });
          if (document.fonts) await document.fonts.load("40px Orbitron").catch(function () {});
          box.clearDice();
          box.setDimensions();
          await box.updateConfig(colours(OWN));
          await box.roll(notation(own));
          if (!added.length) return;
          await box.updateConfig(colours(ADDED));
          await box.add(notation(added));
        },
        // Successes glow, the rest dim; on a mishap the 1s turn red.
        mark: function (mishap) {
          box.diceList.forEach(function (mesh) {
            var value = faceOf(mesh);
            mesh.material.forEach(function (m) {
              m.emissiveIntensity = value >= 6 ? 1.5 : 0.6;
              if (mishap && value === 1 && m.map) redden(m);
            });
          });
          box.renderer.render(box.scene, box.camera);
        },
        faces: function () { return box.diceList.map(function (m) { return { size: Number(m.notation.type.slice(1)), value: faceOf(m) }; }); },
        box: box, // for the checks
      };
    },
  };
})();
