import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/js/pieces-mesh.js';
import * as gpu from '../src/js/board3d.js';
import { THREE } from '../src/js/three-lib.js';
import { computeTrayLayout, projectCellRects25D, hitTestCell25D } from '../src/js/render.js';
import { computeViewportLayout } from '../src/js/ui.js';
import { MICRO_ANATOMY } from '../src/js/config.js';

const widths = [256, 264, 280, 296, 304, 310, 311, 312, 319, 320, 330, 375, 406];

test('Both Android strips fit around the working tray, including landscape and inspection', () => {
  for (const [vw,dvh] of [[320,568],[360,560],[568,320],[863,256]]) {
    const {activeTrayPx,assayTrayPx} = computeViewportLayout({gridSize:5,vw,dvh,uiScale:1.15,safeLeft:20,safeRight:20});
    for (const px of [activeTrayPx,assayTrayPx]) {
      assert.ok(px >= 256 && px <= dvh && px <= vw - 64, `${vw}×${dvh} tray ${px}`);
    }
  }
});

test('Working 2.5D crown contains the whole 44px square with neutral dividers through each turn', () => {
  for (const gridSize of [4,5]) for (const outerPx of widths) for (const dpr of [1,1.5,2,3]) {
    const layout = computeTrayLayout({gridSize,outerPx,dpr,playTray:true});
    const cut = layout.outerCut ?? MICRO_ANATOMY.chamferRatio;
    for (let turn=0;turn<4;turn++) {
      const cells = projectCellRects25D(layout,turn);
      const pick = (x,y) => hitTestCell25D(x,y,layout,turn)?.logicalIdx;
      for (const r of cells) {
        const square = Math.min(r.width,r.height,2*(1-cut)/(1/r.width+1/r.height));
        assert.ok(square>=44, `${outerPx} × ${gridSize}: ${square}px inscribed`);
        for (const x of [-22,0,22]) for (const y of [-22,0,22]) {
          assert.equal(pick(r.cx+x,r.cy+y),r.logicalIdx);
        }
        if (r.vc+1<gridSize) {
          const right = cells[r.vIdx+1];
          assert.ok(r.x+r.width < right.x);
          assert.equal(pick((r.x+r.width+right.x)/2,r.cy),undefined);
        }
        if (r.vr+1<gridSize) {
          const below = cells[r.vIdx+gridSize];
          assert.ok(r.y+r.height < below.y);
          assert.equal(pick(r.cx,(r.y+r.height+below.y)/2),undefined);
        }
      }
    }
  }
});

// Convex hull of the flat sculpted crown, not the outer wall, rim or hit box.
function hull(points) {
  const cross = ([x,y],[u,v],[a,b]) => (u-x)*(b-y)-(v-y)*(a-x);
  function half(list) {
    const out = [];
    for (const p of list) {
      while (out.length>1 && cross(out.at(-2),out.at(-1),p)<=0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  }
  points.sort(([x,y],[u,v])=>x-u||y-v);
  return half(points).concat(half(points.reverse()));
}

test('Working quartz top alone contains 44px and resizing restores the original sculpt', () => {
  for (const n of [4,5]) {
    const camera = new THREE.PerspectiveCamera(18,1,.25,120);
    const spec = gpu.computeTray3DGridSpec(n);
    const {topGeo} = gpu.createBlenderQuartzCubeSubGeometries(spec.cubeSpan,spec.cubeHeight);
    const {position,normal,uv} = topGeo.attributes;
    const texture = uv.array.slice();
    const xyz = position.array.slice(), normals = normal.array.slice();
    for (const width of widths) {
      gpu.fitTrayCamera(camera,width,width,spec,true);
      gpu.fitQuartzShoulder(topGeo,spec,width,true);
      const span = 2 * Math.max(...Array.from({length:position.count},(_,i)=>Math.abs(position.getX(i))));
      for (let i=0; i<position.count; i++) {
        assert.ok(Math.abs(uv.getX(i) - .5 - position.getX(i)/span) < .0002, 'planar letter and badge u');
        assert.ok(Math.abs(uv.getY(i) - .5 + position.getZ(i)/span) < .0002, 'planar letter and badge v');
      }
      for (const cell of spec.cells) {
        const project = (x,y,z) => {
          const p = new THREE.Vector3(cell.x+x,spec.cubeTopY+y,cell.z+z).project(camera);
          return [p.x*width/2,p.y*width/2];
        };
        const [cx,cy] = project(0,0,0);
        const points = [];
        for (let i=0;i<position.count;i++) if (position.getY(i)>0) {
          points.push(project(position.getX(i),position.getY(i)-spec.cubeHeight/2,position.getZ(i)));
        }
        const rim = hull(points);
        assert.ok(rim.length>=4);
        rim.forEach(([x,y],i) => {
          const [u,v] = rim[(i+1)%rim.length];
          const dist = ((u-x)*(cy-y)-(v-y)*(cx-x))/(Math.abs(u-x)+Math.abs(v-y));
          assert.ok(dist>=22, `${width} × ${n}: only ${dist*2}px inscribed`);
        });
      }
    }
    gpu.fitQuartzShoulder(topGeo,spec,Infinity,true);
    assert.deepEqual(uv.array,texture);
    assert.deepEqual(position.array,xyz);
    assert.deepEqual(normal.array,normals);
  }
});
