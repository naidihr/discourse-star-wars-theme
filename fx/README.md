# 3D scenes

Source for `assets/star-wars-fx.js`, which the theme loads only when `hyperspace_3d` or a 3D `background_scene` is switched on.

    npm install
    npm run build

Commit the rebuilt `assets/star-wars-fx.js` along with your changes: Discourse installs the built file, and ignores this folder.

Scenes: `hyperspace`, `station`, `trench`, `suns`, `duel`. To use one elsewhere:

```html
<canvas id="scene" style="width:100%;height:400px"></canvas>
<script src="star-wars-fx.js"></script>
<script>
  const fx = StarWarsFX.create(document.getElementById("scene"), { scene: "station" });
  fx.play();
  // fx.action() fires / strikes / jumps, fx.show("duel") switches scene, fx.destroy() frees it
</script>
```

Open `demo.html` through a local web server to see them all.
