/* figuren-glb.js — Studio-Modelle (../../modelle/*.glb) als Spielfiguren.
 *
 * Die Studio-Modelle bestehen aus vielen Einzelteilen (Ritter: 176 Teile, je
 * ~2300 Dreiecke, zusammen 160k). Für eine Karte mit Dutzenden Figuren ist das
 * viel zu schwer. Deshalb wird jedes Modell EINMAL nach dem Laden „gebacken“:
 *   • jedes Teil per Vertex-Clustering (in seinem eigenen Raum, je Achse eigene
 *     Zellgröße) vereinfacht → Formen bleiben, Dreiecke schrumpfen um ~95 %;
 *   • alle Teile zu EINEM SkinnedMesh vereint: jedes Teil hängt mit Gewicht 1
 *     am nächsten bewegten Knoten (Knochen bzw. animierter Knoten wie Wurfarm,
 *     Rad) → 1 Draw-Call je Figur, die Studio-Animationen laufen trotzdem;
 *   • Materialfarben als Vertex-Farben (linear → sRGB, das Spiel rendert ohne
 *     Ausgabe-Kodierung). Hausfarbe: je Haus eine eigene Farbspur, Lage/Normalen/
 *     Gewichte werden geteilt.
 *
 * Benutzung:
 *   WBGlbFig.load(name, opts) → Promise<proto>   (proto.ready nach dem Laden)
 *   WBGlbFig.get(name)        → proto | null
 *   WBGlbFig.instance(name, {tint, recolor, height, clip, filterTracks, mapTrack, pose})
 *       mapTrack(track) → neue Spur oder null (Spur unverändert)
 *       → { root, mixer, actions, height }  (eigenes Skelett je Instanz)
 *
 * Nur three r128 (window.THREE + THREE.GLTFLoader), klassisches Skript.
 */
(function(){
  'use strict';
  const T = window.THREE;
  if(!T) return;

  const protos = new Map();     // name → proto
  const pending = new Map();    // name → Promise

  /* lineare Farbe → sRGB-Wert (das Spiel rendert linear; Hex-Farben gelten dort als sRGB) */
  function lin2srgb(c){ return c <= 0.0031308 ? c*12.92 : 1.055*Math.pow(c, 1/2.4) - 0.055; }

  /* Vertex-Clustering eines Teils in seinem lokalen Raum.
     cellMin: kleinste Zellgröße (lokale Einheiten), n: Zellen je Achse bei großen Teilen. */
  function clusterPart(pos, nor, idx, n, cellMinLocal){
    const cnt = pos.count;
    let mn=[Infinity,Infinity,Infinity], mx=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<cnt;i++){
      const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
      if(x<mn[0])mn[0]=x; if(y<mn[1])mn[1]=y; if(z<mn[2])mn[2]=z;
      if(x>mx[0])mx[0]=x; if(y>mx[1])mx[1]=y; if(z>mx[2])mx[2]=z;
    }
    const cell=[0,0,0];
    for(let a=0;a<3;a++){
      const ext = mx[a]-mn[a];
      // je Achse: ext/n, aber nicht feiner als cellMin — und mindestens 2 Zellen,
      // damit flache Teile (Klinge, Sehne) nicht zu einer Fläche zusammenfallen
      let c = Math.max(ext/n, cellMinLocal[a]);
      if(ext > 0) c = Math.min(c, ext/2 + 1e-9);
      cell[a] = c > 0 ? c : 1;
    }
    const map = new Map();
    const cx=[],cy=[],cz=[],nx=[],ny=[],nz=[],cc=[];
    const vcell = new Int32Array(cnt);
    for(let i=0;i<cnt;i++){
      const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
      const k = Math.floor((x-mn[0])/cell[0]) + ',' + Math.floor((y-mn[1])/cell[1]) + ',' + Math.floor((z-mn[2])/cell[2]);
      let id = map.get(k);
      if(id === undefined){ id = cx.length; map.set(k,id); cx.push(0);cy.push(0);cz.push(0);nx.push(0);ny.push(0);nz.push(0);cc.push(0); }
      cx[id]+=x; cy[id]+=y; cz[id]+=z; cc[id]++;
      if(nor){ nx[id]+=nor.getX(i); ny[id]+=nor.getY(i); nz[id]+=nor.getZ(i); }
      vcell[i]=id;
    }
    for(let id=0; id<cx.length; id++){
      cx[id]/=cc[id]; cy[id]/=cc[id]; cz[id]/=cc[id];
      const l = Math.hypot(nx[id],ny[id],nz[id]) || 1; nx[id]/=l; ny[id]/=l; nz[id]/=l;
    }
    const tris=[]; const seen=new Set();
    const triCount = idx ? idx.count/3 : cnt/3;
    for(let t=0;t<triCount;t++){
      const a = vcell[idx ? idx.getX(t*3)   : t*3];
      const b = vcell[idx ? idx.getX(t*3+1) : t*3+1];
      const c = vcell[idx ? idx.getX(t*3+2) : t*3+2];
      if(a===b || b===c || a===c) continue;
      // doppelte Dreiecke (gleiche Zellen, gleiche Drehrichtung) nur einmal
      let k;
      if(a<b && a<c) k=a+','+b+','+c; else if(b<a && b<c) k=b+','+c+','+a; else k=c+','+a+','+b;
      if(seen.has(k)) continue; seen.add(k);
      tris.push(a,b,c);
    }
    return { cx,cy,cz,nx,ny,nz, tris, hasNormals: !!nor };
  }

  /* Ein geladenes glTF zu einem Vorlagen-Objekt backen. */
  function bake(gltf, opts){
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const detail = opts.detail || 5;

    // bewegte Knoten = Ziele der Animationen (+ Skin-Gelenke)
    const moving = new Set();
    gltf.animations.forEach(clip => clip.tracks.forEach(tr => {
      const nm = tr.name.split('.')[0]; const o = scene.getObjectByName(nm); if(o) moving.add(o);
    }));
    scene.traverse(o => { if(o.isSkinnedMesh && o.skeleton) o.skeleton.bones.forEach(b => moving.add(b)); });

    // Gesamtmaß für die Mindest-Zellgröße
    const box = new T.Box3();
    const parts = [];
    scene.traverse(o => {
      if(!o.isMesh || o.isSkinnedMesh) return;
      if(!o.geometry || !o.geometry.attributes.position) return;
      if(o.visible === false) return;
      parts.push(o);
      o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
    });
    const size = box.getSize(new T.Vector3());
    const figH = Math.max(size.x, size.y, size.z) || 1;
    const cellWorld = figH / (opts.minCells || 60);

    // Knochenliste: Index 0 = Wurzel (scene), dann alle bewegten Knoten
    const bones = [scene];
    moving.forEach(o => { if(o !== scene) bones.push(o); });
    const boneIdx = new Map(bones.map((b,i) => [b,i]));
    function boneOf(o){
      let p = o.parent;
      while(p){ if(boneIdx.has(p)) return boneIdx.get(p); p = p.parent; }
      return 0;
    }

    const P=[], N=[], C=[], SI=[], SW=[];
    const colorKind = [];   // je Vertex: Index in colorList
    const colorList = [];   // eindeutige Materialfarben (sRGB) → für Hausfarben-Regeln
    const colorKey = new Map();
    const v = new T.Vector3(), nrm = new T.Vector3(), nm3 = new T.Matrix3();
    const inv = new T.Matrix4().copy(scene.matrixWorld).invert();
    let srcTris = 0;

    parts.forEach(mesh => {
      const g = mesh.geometry;
      const pos = g.attributes.position, nor = g.attributes.normal, idx = g.index;
      srcTris += (idx ? idx.count : pos.count) / 3;
      // Mindestzelle (Welt) in lokale Einheiten des Teils umrechnen (je Achse)
      const ws = new T.Vector3(); mesh.matrixWorld.decompose(new T.Vector3(), new T.Quaternion(), ws);
      const cellMin = [cellWorld/Math.abs(ws.x||1), cellWorld/Math.abs(ws.y||1), cellWorld/Math.abs(ws.z||1)];
      const r = clusterPart(pos, nor, idx, detail, cellMin);
      if(!r.tris.length) return;

      const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const col = (m && m.color) ? [lin2srgb(m.color.r), lin2srgb(m.color.g), lin2srgb(m.color.b)] : [1,1,1];
      const ck = col.map(x => x.toFixed(3)).join(',') + '|' + mesh.name;   // je Teil (Umfärben nach Teilname)
      let ci = colorKey.get(ck);
      if(ci === undefined){ ci = colorList.length; colorKey.set(ck, ci); colorList.push({ rgb: col, part: mesh.name, mat: m && m.name }); }

      const mw = new T.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
      nm3.getNormalMatrix(mw);
      const bi = boneOf(mesh);
      for(let t=0; t<r.tris.length; t++){
        const id = r.tris[t];
        v.set(r.cx[id], r.cy[id], r.cz[id]).applyMatrix4(mw);
        P.push(v.x, v.y, v.z);
        nrm.set(r.nx[id], r.ny[id], r.nz[id]).applyMatrix3(nm3).normalize();
        N.push(nrm.x, nrm.y, nrm.z);
        C.push(col[0], col[1], col[2]);
        colorKind.push(ci);
        SI.push(bi, 0, 0, 0); SW.push(1, 0, 0, 0);
      }
    });

    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal',   new T.Float32BufferAttribute(N, 3));
    geo.setAttribute('color',    new T.Float32BufferAttribute(C, 3));
    geo.setAttribute('skinIndex',  new T.Uint16BufferAttribute(SI, 4));
    geo.setAttribute('skinWeight', new T.Float32BufferAttribute(SW, 4));
    if(!opts.smooth) geo.computeVertexNormals();   // nicht-indiziert → flache Facetten (Low-Poly-Look)
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    geo.boundingSphere.radius *= 1.5;   // Spielraum für Animationen (Schwert hoch, Wurfarm) → Culling bleibt an

    // Vorlage = Knochengerüst ohne Meshes + EIN SkinnedMesh unter der Wurzel
    parts.forEach(o => { if(o.parent) o.parent.remove(o); });
    const drop=[]; scene.traverse(o => { if(o.isSkinnedMesh) drop.push(o); });
    drop.forEach(o => o.parent && o.parent.remove(o));

    const bb = geo.boundingBox;
    return {
      template: scene, bones, geo, colorKind: Int32Array.from(colorKind), colorList,
      clips: gltf.animations, srcTris, tris: P.length/9,
      yMin: bb.min.y, yMax: bb.max.y, height: bb.max.y - bb.min.y,
      variants: new Map(), ready: true
    };
  }

  function load(name, opts){
    opts = opts || {};
    if(protos.has(name)) return Promise.resolve(protos.get(name));
    if(pending.has(name)) return pending.get(name);
    const url = opts.url || ('../../modelle/' + name + '.glb');
    const p = new Promise((res, rej) => {
      if(!T.GLTFLoader){ rej(new Error('GLTFLoader fehlt')); return; }
      new T.GLTFLoader().load(url, gltf => {
        try{
          const pr = bake(gltf, opts);
          pr.name = name;
          protos.set(name, pr);
          console.info('[glbfig]', name, Math.round(pr.srcTris), '→', pr.tris, 'Dreiecke,', pr.bones.length, 'Knochen');
          res(pr);
        }catch(e){ rej(e); }
      }, undefined, rej);
    });
    pending.set(name, p);
    p.catch(e => console.warn('[glbfig] Ladefehler', name, e));
    return p;
  }

  /* Farbvariante (geteilte Lage/Normalen/Gewichte, eigene Farbspur).
     recolor(rgb[0..1], info) → neues rgb oder null (unverändert). */
  function variant(pr, key, recolor){
    let g = pr.variants.get(key);
    if(g) return g;
    g = pr.geo;
    if(recolor){
      const map = pr.colorList.map(c => recolor(c.rgb.slice(), c) || c.rgb);
      const arr = new Float32Array(pr.colorKind.length * 3);
      for(let i=0;i<pr.colorKind.length;i++){ const c = map[pr.colorKind[i]]; arr[i*3]=c[0]; arr[i*3+1]=c[1]; arr[i*3+2]=c[2]; }
      g = new T.BufferGeometry();
      ['position','normal','skinIndex','skinWeight'].forEach(a => g.setAttribute(a, pr.geo.attributes[a]));
      g.setAttribute('color', new T.BufferAttribute(arr, 3));
      g.boundingBox = pr.geo.boundingBox; g.boundingSphere = pr.geo.boundingSphere;
    }
    pr.variants.set(key, g);
    return g;
  }

  let _mat = null;
  function material(){
    if(!_mat) _mat = new T.MeshStandardMaterial({ vertexColors: true, skinning: true, roughness: 0.62, metalness: 0.12 });
    return _mat;
  }

  /* Knotengerüst klonen und Original→Klon zuordnen (parallel traversiert,
     unabhängig von Namen). */
  function cloneMapped(src){
    const dst = src.clone(true);
    const map = new Map();
    (function walk(a, b){ map.set(a, b); for(let i=0;i<a.children.length;i++) walk(a.children[i], b.children[i]); })(src, dst);
    return { dst, map };
  }

  /* Eine Instanz bauen. o: { key, recolor, height, clip, filterTracks, mapTrack, pose, timeOffset } */
  function instance(name, o){
    const pr = protos.get(name);
    if(!pr) return null;
    o = o || {};
    const { dst, map } = cloneMapped(pr.template);
    dst.position.set(0,0,0); dst.rotation.set(0,0,0); dst.scale.set(1,1,1);
    if(o.pose) o.pose(dst);
    dst.updateMatrixWorld(true);
    const bones = pr.bones.map(b => map.get(b));
    const mesh = new T.SkinnedMesh(variant(pr, o.key || 'orig', o.recolor), material());
    mesh.castShadow = true;
    dst.add(mesh);
    // Ruhelage: die Knochen stehen wie beim Backen → Inverse aus dem Gerüst der Vorlage
    const skel = new T.Skeleton(bones, pr.bones.map(b => {
      const m = new T.Matrix4().multiplyMatrices(new T.Matrix4().copy(pr.template.matrixWorld).invert(), b.matrixWorld);
      return m.invert();
    }));
    mesh.bind(skel, new T.Matrix4());

    // Größe: Unterkante auf y=0, auf Zielhöhe skaliert
    const wrap = new T.Group();
    const s = o.height ? o.height / pr.height : 1;
    dst.scale.setScalar(s);
    dst.position.y = -pr.yMin * s;
    wrap.add(dst);

    let mixer = null; const actions = {};
    if(pr.clips.length){
      mixer = new T.AnimationMixer(dst);
      pr.clips.forEach(c => {
        let clip = c;
        if(o.filterTracks || o.mapTrack){
          let tracks = c.tracks;
          if(o.filterTracks) tracks = tracks.filter(tr => o.filterTracks(tr.name));
          if(o.mapTrack) tracks = tracks.map(tr => o.mapTrack(tr) || tr);
          clip = new T.AnimationClip(c.name, c.duration, tracks);
        }
        actions[c.name] = mixer.clipAction(clip);
      });
      const first = o.clip && actions[o.clip];
      if(first){ first.play(); mixer.update(o.timeOffset != null ? o.timeOffset : Math.random()*4); }
    }
    return { root: wrap, model: dst, mixer, actions, height: pr.height * s };
  }

  window.WBGlbFig = { load, get: n => protos.get(n) || null, instance, _bake: bake };
})();
