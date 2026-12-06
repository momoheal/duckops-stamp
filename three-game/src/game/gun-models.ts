// 低多边形枪械程序化模型（移植自用户搭建的「Dark Ops 低多边形枪械展厅」）。
// 所有模型：+X 为枪口方向，Y 向上，单位约为“米”；调用 buildGunModel(id) 得到 { group, muzzle, spin }。
// 源建模代码为原样移植，使用宽松类型（ts-nocheck）以保留原有几何细节。
// @ts-nocheck
import * as THREE from 'three';
import { WEAPONS } from './data';
import type { TuneType } from './warehouse';

export interface GunModel {
  group: THREE.Group;
  muzzle?: THREE.Object3D;
  spin?: THREE.Group;
}

const GUN_COLORS: Record<string, string> = {
  pistol: '#2b2b2e', smg: '#303338', mp9: '#33373d', shotgun: '#5a3d26',
  rifle: '#3a3f36', ak: '#4a3324', sniper: '#4a5a3a', dmr: '#3c4631',
  lmg: '#2f3230', frostmp9: '#7fd8ef', m4legend: '#8e5bd6',
  awmlegend: '#c0392b', minigun: '#6b4a1e', ironbreaker: '#8f1d1d',
  rpg: '#4d5238', aa12: '#2d5a52', hk416: '#2f3d4a', barrett: '#5a5f45',
};

/* ============ 建模工具 ============ */
      var _matCache = {};
      function mat(color, rough, metal, extra) {
        var k = color + "|" + rough + "|" + metal + "|" + (extra ? JSON.stringify(extra) : "");
        if (_matCache[k]) return _matCache[k];
        var o = { color: new THREE.Color(color), roughness: rough, metalness: metal, flatShading: true };
        if (extra) for (var p in extra) o[p] = extra[p];
        var m = new THREE.MeshStandardMaterial(o);
        _matCache[k] = m;
        return m;
      }
      function shade(hex, f) {
        var c = new THREE.Color(hex);
        c.multiplyScalar(f);
        return "#" + c.getHexString();
      }
      /* 零件登记：记录原位与分解方向 */
      function reg(mesh, ex, ey, ez) {
        mesh.userData.home = mesh.position.clone();
        mesh.userData.exp = new THREE.Vector3(ex || 0, ey || 0, ez || 0);
        mesh.castShadow = true;
        return mesh;
      }
      function B(parent, w, h, d, color, x, y, z, o) {
        o = o || {};
        var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
          o.mat || mat(color, o.rough != null ? o.rough : 0.62, o.metal != null ? o.metal : 0.35));
        m.position.set(x, y, z);
        if (o.rx) m.rotation.x = o.rx;
        if (o.ry) m.rotation.y = o.ry;
        if (o.rz) m.rotation.z = o.rz;
        parent.add(m);
        return reg(m, o.ex, o.ey, o.ez);
      }
      /* 圆柱：默认沿 X 轴（枪管方向） */
      function CY(parent, r1, r2, len, color, x, y, z, o) {
        o = o || {};
        var m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, o.seg || 10),
          o.mat || mat(color, o.rough != null ? o.rough : 0.5, o.metal != null ? o.metal : 0.55));
        m.position.set(x, y, z);
        m.rotation.z = Math.PI / 2;
        if (o.rx) m.rotation.x = o.rx;
        if (o.ry) m.rotation.y = o.ry;
        if (o.rz) m.rotation.z = Math.PI / 2 + o.rz;
        if (o.axis === "y") m.rotation.set(0, 0, 0);
        if (o.axis === "z") m.rotation.set(Math.PI / 2, 0, 0);
        parent.add(m);
        return reg(m, o.ex, o.ey, o.ez);
      }
      function CO(parent, r, h, color, x, y, z, o) {
        o = o || {};
        var m = new THREE.Mesh(new THREE.ConeGeometry(r, h, o.seg || 10),
          o.mat || mat(color, 0.55, 0.4));
        m.position.set(x, y, z);
        m.rotation.z = -Math.PI / 2; /* 尖朝 +X */
        if (o.rz != null) m.rotation.z = o.rz;
        if (o.rx) m.rotation.x = o.rx;
        parent.add(m);
        return reg(m, o.ex, o.ey, o.ez);
      }
      var STEEL = "#777d84", DARKMETAL = "#1d1e20", BLACKPOLY = "#26282b";

      /* 通用零件：握把（向后倾）、扳机护圈、前倾弹匣、瞄具 */
      function grip(g, x, y, color, len) {
        var grp = new THREE.Group(); grp.position.set(x, y, 0); g.add(grp);
        B(grp, 0.17, len || 0.52, 0.2, color, 0, -(len || 0.52) / 2 + 0.04, 0, { rz: -0.32, ey: -0.7 });
        return grp;
      }
      function triggerGuard(g, x, y, color) {
        B(g, 0.3, 0.05, 0.06, color, x, y, 0, { ey: -0.4 });
        B(g, 0.05, 0.16, 0.05, color, x - 0.13, y + 0.08, 0, { ey: -0.4 });
        B(g, 0.05, 0.15, 0.05, shade(color, 0.8), x + 0.02, y + 0.09, 0, { rz: 0.25, ey: -0.4 });
      }
      /* 弹匣：贴合机匣近竖直下插，只留极轻微前倾；弧形弹匣靠分段顺弧呈现弯曲，
         倾角不随匣长放大，长弹匣也不会看着斜插 */
      function magFwd(g, x, y, len, w, color, curve) {
        var grp = new THREE.Group(); grp.position.set(x, y, 0); grp.rotation.z = curve ? 0.05 : 0.03; g.add(grp);
        grp.name = 'factory-magazine';
        reg(grp, 0.1, -1, 0);
        if (curve) {
          B(grp, w, len * 0.55, w * 1.15, color, 0, -len * 0.27, 0, {});
          var low = new THREE.Group(); low.position.set(0.01, -len * 0.52, 0); low.rotation.z = 0.07; grp.add(low);
          B(low, w * 0.96, len * 0.55, w * 1.1, shade(color, 0.92), 0, -len * 0.26, 0, {});
          B(low, w * 1.05, 0.07, w * 1.2, shade(color, 0.7), 0.01, -len * 0.55, 0, {});
        } else {
          B(grp, w, len, w * 1.15, color, 0, -len / 2, 0, {});
          B(grp, w * 1.08, 0.07, w * 1.25, shade(color, 0.7), 0, -len - 0.02, 0, {});
        }
        return grp;
      }
      function scopeTube(g, x, y, len, r, color, ex) {
        var grp = new THREE.Group(); grp.position.set(x, y, 0); g.add(grp); reg(grp, 0, 1, 0);
        grp.name = 'factory-optic';
        CY(grp, r, r, len, color, 0, 0, 0, { seg: 12 });
        CY(grp, r * 1.35, r * 1.35, len * 0.22, shade(color, 0.8), -len * 0.36, 0, 0, { seg: 12 });
        CY(grp, r * 1.2, r * 1.2, len * 0.16, shade(color, 0.8), len * 0.4, 0, 0, { seg: 12 });
        CY(grp, r * 0.7, r * 0.7, 0.03, "#9fd4e8", len * 0.49, 0, 0, { seg: 12, mat: mat("#9fd4e8", 0.15, 0.1, { emissive: 0x2a4a5a }) });
        B(grp, 0.07, 0.16, 0.07, shade(color, 0.75), -len * 0.22, -r - 0.06, 0, {});
        B(grp, 0.07, 0.16, 0.07, shade(color, 0.75), len * 0.22, -r - 0.06, 0, {});
        return grp;
      }
      function bipod(g, x, y, color) {
        const up = new THREE.Vector3(0, 1, 0);
        [-1, 1].forEach(function (s) {
          const hinge = new THREE.Vector3(x, y - .01, s * .10);
          const foot = new THREE.Vector3(x + .14, y - .65, s * .51);
          const direction = hinge.clone().sub(foot);
          const center = hinge.clone().lerp(foot, .5);
          const leg = B(g, .062, direction.length(), .062, color, center.x, center.y, center.z, { ey: -.6, ez: s * .5 });
          leg.name = 'bipod-leg';
          leg.quaternion.setFromUnitVectors(up, direction.normalize());
          B(g, .15, .045, .12, shade(color, .8), foot.x, foot.y - .01, foot.z, { ey: -.6, ez: s * .5 }).name = 'bipod-foot';
        });
        B(g, 0.12, 0.1, 0.3, shade(color, 0.8), x, y + 0.02, 0, { ey: -0.5 });
      }
      function muzzleBrake(g, x, y, r, color) {
        CY(g, r * 1.25, r * 1.25, 0.34, color, x, y, 0, { seg: 10, ex: 1.2 });
        CY(g, r * 0.8, r * 0.8, 0.1, DARKMETAL, x + 0.2, y, 0, { seg: 8, ex: 1.2 });
      }
      function muzzleRef(g, x, y) {
        var o = new THREE.Object3D(); o.position.set(x, y, 0); g.add(o); return o;
      }
      /* 用侧视轮廓挤出实体，避免主枪身只由矩形堆叠、轮廓彼此雷同。 */
      function profile(parent, points, depth, color, z, options) {
        options = options || {};
        var shape = new THREE.Shape();
        shape.moveTo(points[0][0], points[0][1]);
        for (var i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
        shape.closePath();
        var mesh = new THREE.Mesh(
          new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: false, curveSegments: 1 }),
          options.mat || mat(color, options.rough != null ? options.rough : 0.62, options.metal != null ? options.metal : 0.35),
        );
        mesh.position.z = z == null ? -depth / 2 : z;
        parent.add(mesh);
        return reg(mesh, options.ex, options.ey, options.ez);
      }
      /* 外露侧面的扳机护圈；通用 triggerGuard 位于枪身中线，厚机匣会遮住它。 */
      function sideGuard(parent, x, y, z, color, width, height) {
        var w = width || 0.34, h = height || 0.22, d = 0.045;
        B(parent, w, d, d, color, x, y - h / 2, z, {});
        B(parent, d, h, d, color, x - w / 2, y, z, {});
        B(parent, d, h * 0.72, d, color, x + w / 2, y + h * 0.04, z, { rz: -0.14 });
        B(parent, w * 0.36, d * 0.8, d * 0.8, shade(color, 0.78), x + w * 0.08, y - h * 0.39, z + d * 0.3, {});
      }

      /* ============ 各枪建模（+X 为枪口方向） ============ */
      function buildPistol(w) {
        var g = new THREE.Group();
        var base = w.color, slide = shade(base, 1.5), dark = shade(base, 0.6);
        B(g, 1.45, 0.15, 0.19, dark, 0.08, -0.06, 0, { ex: -0.2, ey: -0.3 });            // 套筒座/底把
        B(g, 1.3, 0.15, 0.085, slide, 0.16, 0.13, 0.068, { ex: 0.3, ey: 0.7 });          // 套筒左壁（开放式）
        B(g, 1.3, 0.15, 0.085, slide, 0.16, 0.13, -0.068, { ex: 0.3, ey: 0.7 });
        CY(g, 0.052, 0.052, 1.34, STEEL, 0.18, 0.13, 0, { seg: 10, ex: 1 });            // 外露枪管
        CY(g, 0.07, 0.07, 0.16, dark, 0.88, 0.13, 0, { seg: 10, ex: 1.2 });             // 枪口套
        B(g, 0.09, 0.12, 0.1, dark, -0.52, 0.16, 0, { ey: 0.8 });                        // 后瞄
        B(g, 0.06, 0.09, 0.06, dark, 0.78, 0.17, 0, { ey: 0.8 });                        // 前瞄
        B(g, 0.1, 0.14, 0.12, dark, -0.66, 0.1, 0, { rz: 0.5, ex: -0.8, ey: 0.4 });      // 击锤
        grip(g, -0.52, -0.12, base, 0.62);
        B(g, 0.2, 0.66, 0.23, shade(base, 1.25), -0.585, -0.42, 0, { rz: -0.32, ey: -0.7 }); // 握把片
        B(g, 0.24, 0.07, 0.22, dark, -0.68, -0.76, 0, { rz: -0.32, ey: -1 }).name = 'factory-magazine-cap';
        triggerGuard(g, 0.22, -0.22, dark);
        B(g, 0.16, 0.06, 0.21, slide, -0.2, 0.03, 0, { ey: 0.5 });                      // 套筒后段
        return { g: g, muzzle: muzzleRef(g, 1.0, 0.13) };
      }

      function buildMP5(w) {
        var g = new THREE.Group();
        var base = w.color, dark = shade(base, 0.62), lite = shade(base, 1.3);
        CY(g, 0.155, 0.155, 1.75, base, 0.15, 0.1, 0, { seg: 12, ex: 0.2 });            // 机匣管
        B(g, 1.15, 0.2, 0.22, dark, 0.05, -0.1, 0, { ey: -0.3 });                       // 下机匣
        CY(g, 0.05, 0.05, 0.62, dark, 1.28, 0.1, 0, { seg: 8, ex: 1 });                 // 枪管
        CY(g, 0.062, 0.062, 0.9, lite, 0.62, 0.24, 0, { seg: 8, ey: 0.5 });             // 拉机柄管
        B(g, 0.8, 0.3, 0.33, dark, 0.78, 0.02, 0, { ex: 0.7 });                          // 护木
        [-0.18, 0, 0.18].forEach(function (dx) {
          B(g, 0.06, 0.32, 0.35, shade(base, 0.75), 0.78 + dx, 0.02, 0, { ex: 0.7 });   // 护木肋
        });
        B(g, 0.07, 0.3, 0.07, dark, 1.32, 0.26, 0, { ey: 0.8 });                         // 前瞄柱
        CY(g, 0.075, 0.075, 0.05, dark, 1.32, 0.44, 0, { axis: "z", seg: 10, ey: 0.9 }); // 前瞄环
        CY(g, 0.11, 0.11, 0.14, dark, -0.68, 0.3, 0, { axis: "y", seg: 10, ey: 0.8 });   // 后瞄鼓
        B(g, 0.88, 0.36, 0.21, base, -1.15, 0.02, 0, { ex: -1 });                       // 实心枪托
        B(g, 0.09, 0.44, 0.23, dark, -1.6, 0.0, 0, { ex: -1.2 });                       // 托底板
        B(g, 0.3, 0.1, 0.2, dark, -0.72, 0.16, 0, { ey: 0.5 });                         // 机匣尾
        B(g, 0.24, 0.2, 0.25, dark, 0.13, -0.2, 0, { rz: 0.05, ey: -0.4 });             // 弹匣井座
        /* MP5 弧形弹匣：三段顺弧逐段加大前弯角，段与段交错搭接不断层，
           匣身越往下越向前弯，是 MP5 标志性的香蕉形弧线，不再套用通用弹匣 */
        var mag5 = new THREE.Group(); mag5.position.set(0.14, -0.24, 0); g.add(mag5); reg(mag5, 0.1, -1, 0);
        mag5.name = 'factory-magazine';
        var segTilt = [0.05, 0.14, 0.23], stepX = 0, stepY = 0;
        for (var mi = 0; mi < 3; mi++) {
          var seg = new THREE.Group(); seg.position.set(stepX, stepY, 0); seg.rotation.z = segTilt[mi]; mag5.add(seg);
          B(seg, 0.16, 0.34, 0.18, mi === 1 ? shade(lite, 0.92) : lite, 0, -0.16, 0, {});
          stepX += Math.sin(segTilt[mi]) * 0.3; stepY -= Math.cos(segTilt[mi]) * 0.3;
        }
        var magTip = new THREE.Group(); magTip.position.set(stepX, stepY, 0); magTip.rotation.z = segTilt[2]; mag5.add(magTip);
        B(magTip, 0.18, 0.07, 0.2, dark, 0, -0.02, 0, {});                               // 弹匣底托（顺末段弧线）
        grip(g, -0.42, -0.16, dark, 0.5);
        triggerGuard(g, -0.05, -0.3, dark);
        return { g: g, muzzle: muzzleRef(g, 1.62, 0.1) };
      }

      function buildMP9(w, frost) {
        var g = new THREE.Group();
        var base = frost ? "#a8e2f2" : w.color;
        var body = frost ? "#8fd4ec" : base;
        var dark = frost ? "#5ba8c4" : shade(base, 0.6);
        var lite = frost ? "#e8faff" : shade(base, 1.35);
        var accent = frost ? "#ffffff" : shade(base, 1.6);
        B(g, 1.5, 0.42, 0.3, body, 0, 0.05, 0, { ey: 0.2 });                             // 方正机匣
        B(g, 1.1, 0.08, 0.34, dark, 0.05, 0.3, 0, { ey: 0.7 });                         // 顶导轨
        B(g, 0.22, 0.16, 0.2, dark, -0.3, 0.42, 0, { ey: 0.9 });                        // 小型瞄具
        CY(g, 0.045, 0.045, 0.34, DARKMETAL, 0.9, 0.08, 0, { seg: 8, ex: 1 });          // 枪管
        CY(g, 0.105, 0.105, 0.52, dark, 1.28, 0.08, 0, { seg: 10, ex: 1.2 });           // 消音器式枪口
        B(g, 0.66, 0.15, 0.17, body, -1.02, 0.22, 0, { ex: -0.9, ey: 0.4 });            // 折叠托杆
        B(g, 0.09, 0.42, 0.2, dark, -1.36, 0.08, 0, { ex: -1.2 });                      // 托底板
        B(g, 0.13, 0.42, 0.15, dark, 0.42, -0.32, 0, { rz: 0.1, ey: -0.7 });            // 前握把
        magFwd(g, -0.08, -0.16, 0.62, 0.14, lite, false);                               // 直弹匣（前倾）
        grip(g, -0.55, -0.14, dark, 0.48);
        triggerGuard(g, 0.12, -0.28, dark);
        B(g, 0.3, 0.2, 0.32, accent, 0.55, -0.05, 0, { ez: 0.6 });                      // 侧板点缀
        if (frost) {
          CO(g, 0.09, 0.34, "#eafcff", 0.28, 0.52, 0, { rz: 0, ey: 1 });      // 冰晶（朝上）
          CO(g, 0.07, 0.26, "#eafcff", -0.05, 0.5, 0.1, { rz: 0.4, ey: 1 });
          CO(g, 0.07, 0.26, "#dff6ff", 0.5, 0.48, -0.08, { rz: -0.4, ey: 1 });
          CO(g, 0.06, 0.22, "#eafcff", -1.3, 0.36, 0, { rz: 1.0, ey: 0.8 });
          B(g, 0.5, 0.1, 0.32, "#ffffff", -0.45, 0.24, 0, { ey: 0.6 });                 // 积雪顶盖
        }
        return { g: g, muzzle: muzzleRef(g, 1.58, 0.08) };
      }

      function buildShotgun(w) {
        var g = new THREE.Group();
        var wood = "#6e4a2c", woodDark = "#54371f", metal = "#2c2c2e", dark = "#1e1e20";
        B(g, 1.05, 0.3, 0.22, metal, -0.15, 0.05, 0, { ey: 0.2 });                      // 机匣
        CY(g, 0.062, 0.062, 2.3, dark, 1.35, 0.14, 0, { seg: 10, ex: 0.8 });            // 枪管
        CY(g, 0.055, 0.055, 1.95, shade(metal, 1.3), 1.15, -0.03, 0, { seg: 10, ex: 0.6 }).name = 'factory-tube';
        var pump = new THREE.Group(); pump.position.set(0.95, -0.03, 0); g.add(pump); reg(pump, 0.5, -0.3, 0);
        B(pump, 0.58, 0.21, 0.27, wood, 0, 0, 0, {});                                   // 泵动护木
        [-0.16, 0, 0.16].forEach(function (dx) {
          B(pump, 0.05, 0.23, 0.29, woodDark, dx, 0, 0, {});
        });
        CY(g, 0.075, 0.075, 0.14, dark, 2.52, 0.14, 0, { seg: 8, ex: 1.2 });            // 枪口
        B(g, 0.05, 0.08, 0.05, STEEL, 2.45, 0.24, 0, { ey: 0.8 });                      // 准星珠座
        /* 木枪托：按 M870 侧面轮廓挤出成型——贴腮面自机匣平直向后微降，
           托腹从握把颈向下收成楔形、托尾最高，不再是一块等高方木向上斜放 */
        var stockShape = new THREE.Shape();
        stockShape.moveTo(-0.5, 0.17);
        stockShape.lineTo(-1.62, 0.09);
        stockShape.lineTo(-1.67, -0.42);
        stockShape.lineTo(-1.08, -0.31);
        stockShape.lineTo(-0.7, -0.21);
        stockShape.lineTo(-0.52, -0.05);
        stockShape.closePath();
        var stockMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(stockShape, { depth: 0.18, bevelEnabled: false }),
          mat(wood, 0.72, 0.05));
        stockMesh.position.z = -0.09;
        g.add(stockMesh); reg(stockMesh, -1, 0, 0);
        B(g, 0.52, 0.06, 0.2, woodDark, -1.22, 0.09, 0, { rz: 0.07, ey: 0.5 });          // 贴腮面衬木（顺托顶斜面）
        B(g, 0.07, 0.56, 0.21, woodDark, -1.69, -0.17, 0, { rz: -0.07, ex: -1.2 });     // 托底板（顺托尾斜面）
        B(g, 0.4, 0.08, 0.14, dark, -0.1, -0.14, 0, { ey: -0.5 });                      // 装弹口盖
        triggerGuard(g, -0.28, -0.18, dark);
        return { g: g, muzzle: muzzleRef(g, 2.62, 0.14) };
      }

      function buildM4(w, legend) {
        var g = new THREE.Group();
        var base = legend ? "#7a4cc4" : w.color;
        var dark = legend ? "#4c2a86" : shade(base, 0.6);
        var lite = legend ? "#a678ee" : shade(base, 1.3);
        var gold = "#d9a441";
        B(g, 1.3, 0.34, 0.24, base, 0, 0.05, 0, { ey: 0.2 });                           // 机匣
        B(g, 0.5, 0.2, 0.26, dark, -0.35, -0.06, 0, { ey: -0.2 });                      // 下机匣
        if (legend) {
          B(g, 1.25, 0.07, 0.14, dark, 0.1, 0.28, 0, { ey: 0.7 });                      // 平顶导轨
          B(g, 0.24, 0.2, 0.22, DARKMETAL, 0.28, 0.42, 0, { ey: 0.9 }).name = 'factory-optic';
          CY(g, 0.045, 0.045, 0.05, "#ff5a4a", 0.28, 0.44, 0.12, { axis: "z", seg: 8, mat: mat("#ff5a4a", 0.3, 0, { emissive: 0x8a1408 }) }).name = 'factory-optic';
          B(g, 1.35, 0.3, 0.3, lite, 1.15, 0.05, 0, { ex: 0.7 });                       // 修长悬浮护木
          for (var i = 0; i < 4; i++) B(g, 0.07, 0.32, 0.32, gold, 0.68 + i * 0.3, 0.05, 0, { ex: 0.7, mat: mat(gold, 0.35, 0.85) });
          B(g, 0.12, 0.36, 0.13, dark, 0.72, -0.3, 0, { rz: 0.18, ey: -0.7 });          // 斜前握把
        } else {
          B(g, 0.95, 0.09, 0.13, dark, 0.05, 0.3, 0, { ey: 0.7 });                      // 提把
          B(g, 0.1, 0.12, 0.13, dark, -0.35, 0.22, 0, { ey: 0.7 });
          B(g, 0.1, 0.12, 0.13, dark, 0.45, 0.22, 0, { ey: 0.7 });
          B(g, 1.05, 0.36, 0.33, dark, 1.05, 0.05, 0, { ex: 0.7 });                     // 圆护木
          [-0.36, -0.12, 0.12, 0.36].forEach(function (dx) {
            B(g, 0.07, 0.38, 0.35, shade(base, 0.8), 1.05 + dx, 0.05, 0, { ex: 0.7 });  // 护木肋
          });
          B(g, 0.07, 0.34, 0.06, dark, 1.72, 0.24, 0, { ey: 0.8 });                     // 三角准星柱
          B(g, 0.16, 0.07, 0.06, dark, 1.72, 0.42, 0, { ey: 0.8 });
        }
        CY(g, 0.05, 0.05, legend ? 0.6 : 0.72, DARKMETAL, legend ? 2.05 : 1.95, 0.08, 0, { seg: 8, ex: 1 });
        CY(g, 0.085, 0.085, 0.24, dark, legend ? 2.38 : 2.36, 0.08, 0, { seg: 8, ex: 1.2 }); // 鸟笼枪口
        CY(g, 0.07, 0.07, 0.5, dark, -0.85, 0.08, 0, { seg: 8, ex: -0.7 });             // 缓冲管
        B(g, 0.58, 0.36, 0.2, base, -1.32, 0.02, 0, { ex: -1 });                        // 伸缩托
        B(g, 0.08, 0.42, 0.22, DARKMETAL, -1.62, 0.0, 0, { ex: -1.2 });                 // 托底板
        magFwd(g, 0.08, -0.14, 0.74, 0.15, legend ? gold : lite, true);                 // 弹匣（前倾）
        grip(g, -0.48, -0.12, dark, 0.52);
        triggerGuard(g, -0.12, -0.26, dark);
        B(g, 0.2, 0.14, 0.05, dark, 0.1, 0.1, 0.14, { ez: 0.7 });                       // 抛壳窗
        return { g: g, muzzle: muzzleRef(g, 2.52, 0.08) };
      }

      function buildAK(w, useCurvedMagazine = true) {
        var g = new THREE.Group();
        var wood = "#6b4426", woodLite = "#7d5230", metal = "#2e2a26", dark = "#201d1a";
        B(g, 1.35, 0.3, 0.22, metal, 0, 0.05, 0, { ey: 0.2 });                          // 机匣
        B(g, 1.0, 0.36, 0.19, wood, -1.15, -0.02, 0, { ex: -1 });                       // 木枪托
        B(g, 0.08, 0.42, 0.21, dark, -1.66, -0.03, 0, { ex: -1.2 });                    // 托底板
        B(g, 0.72, 0.3, 0.29, wood, 0.95, 0.02, 0, { ex: 0.6 });                        // 木护木
        CY(g, 0.055, 0.055, 0.62, woodLite, 0.95, 0.26, 0, { seg: 8, ey: 0.6 });        // 导气管木盖
        CY(g, 0.045, 0.045, 1.35, dark, 1.85, 0.1, 0, { seg: 8, ex: 0.9 });             // 枪管
        CY(g, 0.028, 0.028, 1.1, shade(metal, 1.5), 1.75, -0.06, 0, { seg: 6, ex: 0.7 }); // 通条
        B(g, 0.07, 0.36, 0.06, dark, 2.32, 0.26, 0, { ey: 0.8 });                       // 准星柱
        B(g, 0.05, 0.14, 0.16, dark, 2.32, 0.42, 0, { ey: 0.8 });                       // 准星护耳
        CY(g, 0.075, 0.075, 0.22, dark, 2.6, 0.1, 0, { seg: 8, ex: 1.2 });              // 枪口帽（与枪管同轴，不再斜切）
        B(g, 0.14, 0.1, 0.1, dark, -0.55, 0.24, 0, { ey: 0.7 });                        // 后瞄座
        if (useCurvedMagazine) magFwd(g, 0.18, -0.12, 0.88, 0.15, "#7a4a26", true);     // 香蕉弹匣（顺弧弯曲，近竖直下插）
        grip(g, -0.42, -0.12, wood, 0.52);
        triggerGuard(g, -0.08, -0.26, dark);
        B(g, 0.34, 0.06, 0.05, dark, -0.3, 0.24, 0.13, { rz: -0.15, ez: 0.6 });         // 拉机柄
        return { g: g, muzzle: muzzleRef(g, 2.74, 0.1) };
      }
      function buildAWM(w, legend) {
        var g = new THREE.Group();
        var base = legend ? "#a92c20" : w.color;
        var dark = legend ? "#6e1a12" : shade(base, 0.6);
        var lite = legend ? "#cf4433" : shade(base, 1.3);
        var gold = "#d9a441", goldMat = mat(gold, 0.32, 0.85);
        B(g, 1.55, 0.4, 0.22, base, -0.85, -0.02, 0, { ex: -0.7 });                      // 枪托身
        B(g, 0.55, 0.16, 0.2, dark, -1.05, -0.16, 0, { ex: -0.7, ey: -0.4 });           // 握把凹口下沿
        B(g, 0.5, 0.14, 0.24, lite, -1.15, 0.26, 0, { ey: 0.6 });                       // 贴腮板
        B(g, 0.09, 0.46, 0.24, dark, -1.64, -0.02, 0, { ex: -1.2 });                    // 托底板
        B(g, 0.95, 0.3, 0.25, dark, 0.28, 0.08, 0, { ey: 0.2 });                        // 机匣
        CY(g, 0.055, 0.055, 1.95, legend ? "#7e1d14" : "#3a3f36", 1.65, 0.12, 0, { seg: 10, ex: 0.8 }); // 枪管
        if (legend) {
          [1.05, 1.5, 1.95].forEach(function (x) {
            CY(g, 0.075, 0.075, 0.09, gold, x, 0.12, 0, { seg: 10, ex: 0.9, mat: goldMat }); // 金箍
          });
          for (var s = 0; s < 5; s++) {
            B(g, 0.16, 0.16, 0.03, gold, -1.35 + s * 0.24, 0.02, 0.125, { rz: Math.PI / 4, ez: 0.7, mat: goldMat }); // 龙鳞
          }
        }
        muzzleBrake(g, 2.72, 0.12, 0.075, DARKMETAL);
        scopeTube(g, 0.15, 0.48, 1.0, 0.115, legend ? "#5e130c" : "#24261f");
        CY(g, 0.035, 0.035, 0.3, dark, -0.05, 0.05, 0.2, { axis: "z", seg: 8, ez: 0.7 }); // 拉机柄
        B(g, 0.11, 0.11, 0.11, dark, -0.05, 0.05, 0.38, { ez: 0.9 });                   // 枪栓球
        magFwd(g, 0.32, -0.14, 0.5, 0.17, lite, false);                                 // 盒式弹匣（前倾）
        grip(g, -0.42, -0.14, dark, 0.46);
        triggerGuard(g, -0.02, -0.26, dark);
        bipod(g, 2.05, -0.02, dark);
        if (legend) B(g, 0.7, 0.08, 0.26, gold, -0.85, 0.22, 0, { ey: 0.7, mat: goldMat }); // 金顶线
        return { g: g, muzzle: muzzleRef(g, 2.95, 0.12) };
      }

      function buildSVD(w) {
        var g = new THREE.Group();
        var wood = "#74522f", woodDark = "#573d21", metal = "#33382c", dark = "#22251e";
        B(g, 1.1, 0.28, 0.21, metal, 0, 0.06, 0, { ey: 0.2 });                          // 机匣
        B(g, 0.9, 0.27, 0.28, wood, 1.0, 0.03, 0, { ex: 0.6 });                         // 木护木
        [-0.25, 0, 0.25].forEach(function (dx) {
          B(g, 0.09, 0.1, 0.3, woodDark, 1.0 + dx, 0.1, 0, { ex: 0.6 });                // 散热孔
        });
        CY(g, 0.042, 0.042, 1.55, dark, 2.2, 0.1, 0, { seg: 8, ex: 0.9 });              // 细长枪管
        B(g, 0.16, 0.2, 0.16, dark, 1.55, 0.08, 0, { ey: 0.3 });                        // 导气箍
        B(g, 0.06, 0.34, 0.06, dark, 2.85, 0.26, 0, { ey: 0.8 });                       // 准星柱
        CY(g, 0.062, 0.062, 0.3, dark, 3.05, 0.1, 0, { seg: 8, ex: 1.2 });              // 开槽枪口
        var stock = new THREE.Group(); stock.position.set(-0.5, 0.04, 0); g.add(stock); reg(stock, -1, 0, 0);
        B(stock, 1.05, 0.15, 0.19, wood, -0.5, 0.12, 0, {});                            // 镂空托上梁
        B(stock, 0.95, 0.13, 0.19, wood, -0.48, -0.24, 0, { rz: 0.1 });                 // 镂空托下梁
        B(stock, 0.09, 0.52, 0.21, woodDark, -1.0, -0.05, 0, {});                       // 托底板
        B(stock, 0.42, 0.13, 0.23, woodDark, -0.72, 0.26, 0, {});                       // 贴腮板
        scopeTube(g, -0.05, 0.44, 0.72, 0.095, "#26281f");                              // PSO 瞄具
        B(g, 0.3, 0.14, 0.1, dark, -0.05, 0.26, 0.1, { ey: 0.5 });                      // 瞄具侧座
        magFwd(g, 0.22, -0.1, 0.62, 0.14, shade(metal, 1.35), true);                    // 弧形弹匣（前倾）
        grip(g, -0.4, -0.1, woodDark, 0.44);
        triggerGuard(g, -0.05, -0.22, dark);
        return { g: g, muzzle: muzzleRef(g, 3.22, 0.1) };
      }

      function buildM249(w) {
        var g = new THREE.Group();
        var base = w.color, dark = shade(base, 0.6), lite = shade(base, 1.35);
        B(g, 1.6, 0.44, 0.3, base, 0, 0.06, 0, { ey: 0.2 });                            // 大机匣
        B(g, 1.3, 0.13, 0.33, dark, -0.05, 0.34, 0, { ey: 0.7 });                       // 上机匣盖
        B(g, 0.08, 0.14, 0.08, dark, -0.55, 0.44, 0, { ey: 0.8 });                      // 提把脚
        B(g, 0.08, 0.14, 0.08, dark, 0.3, 0.44, 0, { ey: 0.8 });
        B(g, 1.0, 0.08, 0.1, dark, -0.12, 0.54, 0, { ey: 0.9 });                        // 提把
        B(g, 0.95, 0.4, 0.22, base, -1.25, 0.02, 0, { ex: -1 });                        // 枪托
        B(g, 0.09, 0.46, 0.24, dark, -1.74, 0.0, 0, { ex: -1.2 });                      // 托底板
        CY(g, 0.055, 0.055, 1.6, DARKMETAL, 1.55, 0.12, 0, { seg: 8, ex: 0.9 });        // 枪管
        B(g, 0.85, 0.27, 0.29, lite, 1.0, 0.1, 0, { ex: 0.7 });                         // 隔热护筒
        [-0.28, 0, 0.28].forEach(function (dx) {
          B(g, 0.08, 0.12, 0.31, dark, 1.0 + dx, 0.1, 0, { ex: 0.7 });                  // 护筒孔
        });
        CY(g, 0.08, 0.08, 0.2, dark, 2.4, 0.12, 0, { seg: 8, ex: 1.2 });                // 枪口
        B(g, 0.06, 0.26, 0.06, dark, 2.1, 0.3, 0, { ey: 0.8 });                         // 准星
        var ammo = new THREE.Group(); ammo.position.set(0.28, -0.42, 0); g.add(ammo); reg(ammo, 0.2, -1, 0);
        ammo.name = 'factory-side-feed';
        B(ammo, 0.66, 0.52, 0.38, "#3d4438", 0, 0, 0, {});                              // 弹链箱
        B(ammo, 0.68, 0.09, 0.4, dark, 0, 0.28, 0, {});                                 // 箱盖
        for (var i = 0; i < 4; i++) {
          B(g, 0.11, 0.09, 0.06, "#c8a24a", 0.42 + i * 0.1, -0.12 + i * 0.02, 0.17, { rz: -0.35, ez: 0.6, mat: mat("#c8a24a", 0.35, 0.8) }); // 弹链
        }
        grip(g, -0.5, -0.14, dark, 0.5);
        triggerGuard(g, -0.15, -0.28, dark);
        bipod(g, 1.85, -0.04, dark);
        return { g: g, muzzle: muzzleRef(g, 2.55, 0.12) };
      }

      function buildMinigun(w) {
        var g = new THREE.Group();
        var brass = w.color, dark = "#3a2c14", metal = "#4c4c4c";
        B(g, 1.45, 0.6, 0.52, shade(brass, 0.85), -0.25, 0.08, 0, { ey: 0.2 });         // 机匣壳
        CY(g, 0.27, 0.27, 0.55, dark, -1.2, 0.08, 0, { seg: 12, ex: -0.8 });            // 后部电机
        B(g, 0.08, 0.16, 0.08, dark, -0.6, 0.46, 0, { ey: 0.8 });                       // 提把脚
        B(g, 0.08, 0.16, 0.08, dark, 0.15, 0.46, 0, { ey: 0.8 });
        B(g, 0.9, 0.09, 0.11, dark, -0.22, 0.57, 0, { ey: 0.9 });                       // 顶部提把
        var spin = new THREE.Group(); spin.position.set(0.45, 0.08, 0); g.add(spin); reg(spin, 1, 0, 0);
        for (var i = 0; i < 6; i++) {
          var a = (i / 6) * Math.PI * 2;
          CY(spin, 0.052, 0.052, 1.7, metal, 0.85, Math.cos(a) * 0.17, Math.sin(a) * 0.17, { seg: 8 });
        }
        CY(spin, 0.26, 0.26, 0.14, dark, 0.25, 0, 0, { seg: 14 });                       // 管束环（前）
        CY(spin, 0.26, 0.26, 0.14, dark, 1.45, 0, 0, { seg: 14 });                      // 管束环（后）
        CY(spin, 0.07, 0.07, 1.75, shade(metal, 1.3), 0.85, 0, 0, { seg: 8 });          // 中心轴
        var drum = new THREE.Group(); drum.position.set(-0.35, -0.15, -0.48); g.add(drum); reg(drum, 0, -0.3, -1);
        drum.name = 'factory-side-feed';
        CY(drum, 0.36, 0.36, 0.26, shade(brass, 1.1), 0, 0, 0, { axis: "z", seg: 16 }); // 侧弹鼓
        CY(drum, 0.14, 0.14, 0.3, dark, 0, 0, 0, { axis: "z", seg: 10 });
        B(g, 0.5, 0.18, 0.2, dark, -0.3, 0.12, -0.3, { ry: 0.5, ez: -0.7 });             // 输弹槽
        B(g, 0.14, 0.5, 0.12, dark, -1.05, -0.3, 0.18, { rz: -0.4, rx: 0.3, ey: -0.7 }); // 左握柄
        B(g, 0.14, 0.5, 0.12, dark, -1.05, -0.3, -0.18, { rz: -0.4, rx: -0.3, ey: -0.7 }); // 右握柄
        B(g, 0.12, 0.1, 0.5, dark, -1.22, -0.52, 0, { ey: -0.8 });                      // 握柄横杆
        B(g, 0.06, 0.2, 0.06, dark, 0.6, 0.5, 0, { ey: 0.8 });                          // 前瞄
        return { g: g, spin: spin, muzzle: muzzleRef(g, 2.2, 0.08) };
      }

      function buildIronbreaker(w) {
        var g = new THREE.Group();
        var iron = "#2b2b2f", dark = "#1b1b1e", red = w.color, redLite = "#b02a24";
        B(g, 1.7, 0.5, 0.34, iron, 0, 0.06, 0, { ey: 0.2 });                            // 玄铁机匣
        B(g, 1.0, 0.14, 0.36, red, -0.2, 0.36, 0, { ey: 0.7 });                         // 红色顶盖
        B(g, 0.08, 0.13, 0.08, dark, -0.6, 0.48, 0, { ey: 0.8 });
        B(g, 0.08, 0.13, 0.08, dark, 0.25, 0.48, 0, { ey: 0.8 });
        B(g, 1.0, 0.08, 0.1, dark, -0.17, 0.58, 0, { ey: 0.9 });                        // 提把
        B(g, 1.15, 0.36, 0.36, shade(iron, 1.25), 1.35, 0.08, 0, { ex: 0.7 });          // 枪管护罩
        [-0.35, 0, 0.35].forEach(function (dx) {
          B(g, 0.1, 0.14, 0.38, dark, 1.35 + dx, 0.08, 0, { ex: 0.7 });                 // 护罩散热槽
        });
        CY(g, 0.06, 0.06, 0.55, DARKMETAL, 2.15, 0.08, 0, { seg: 8, ex: 1 });
        muzzleBrake(g, 2.5, 0.08, 0.08, dark);
        B(g, 0.95, 0.46, 0.26, iron, -1.3, 0.0, 0, { ex: -1 });                         // 重型枪托
        B(g, 0.09, 0.52, 0.28, red, -1.8, -0.01, 0, { ex: -1.2 });                      // 红托底板
        /* 红星徽记（挤出星形） */
        var starShape = new THREE.Shape();
        for (var i = 0; i < 10; i++) {
          var ang = (i / 10) * Math.PI * 2 - Math.PI / 2;
          var rr = i % 2 === 0 ? 0.19 : 0.08;
          var px = Math.cos(ang) * rr, py = Math.sin(ang) * rr;
          if (i === 0) starShape.moveTo(px, py); else starShape.lineTo(px, py);
        }
        starShape.closePath();
        var star = new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.04, bevelEnabled: false }),
          mat(redLite, 0.4, 0.3, { emissive: 0x4a0d0a }));
        star.position.set(-0.15, 0.08, 0.18); g.add(star); reg(star, 0, 0, 1);
        var ammoBox = new THREE.Group(); ammoBox.position.set(0.35, -0.1, -0.36); g.add(ammoBox); reg(ammoBox, 0, -0.4, -1);
        ammoBox.name = 'factory-side-feed';
        B(ammoBox, 0.72, 0.42, 0.26, "#3a3d42", 0, 0, 0, {});                            // 侧弹箱
        B(ammoBox, 0.74, 0.08, 0.28, red, 0, 0.22, 0, {});                              // 箱盖红线
        for (var bIdx = 0; bIdx < 7; bIdx++) {
          var t = bIdx / 6;
          B(g, 0.11, 0.09, 0.06, "#c8a24a", 0.62 - t * 0.35, 0.28 + Math.sin(t * Math.PI) * 0.14, -0.3 + t * 0.28,
            { rz: -0.3 + t * 0.5, ez: 0.5, mat: mat("#c8a24a", 0.35, 0.8) });             //  draped 弹链
        }
        B(g, 0.13, 0.4, 0.14, dark, 1.15, -0.32, 0, { rz: 0.12, ey: -0.7 });            // 前握把
        grip(g, -0.55, -0.16, dark, 0.52);
        triggerGuard(g, -0.18, -0.3, dark);
        return { g: g, muzzle: muzzleRef(g, 2.72, 0.08) };
      }

      function buildRPG(w) {
        var g = new THREE.Group();
        var olive = w.color, dark = shade(olive, 0.6), wood = "#7a5a34";
        CY(g, 0.145, 0.145, 3.3, olive, -0.3, 0.1, 0, { seg: 12, ex: -0.2 }).name = 'factory-load-port';
        CY(g, 0.16, 0.16, 0.5, dark, -1.75, 0.1, 0, { seg: 12, ex: -0.6 });             // 筒身环
        CY(g, 0.15, 0.27, 0.55, dark, -2.2, 0.1, 0, { seg: 12, ex: -1 });               // 尾喷口（外张）
        B(g, 1.05, 0.35, 0.35, wood, -0.75, 0.08, 0, { ex: -0.3 });                     // 木质隔热段
        CY(g, 0.05, 0.05, 0.55, STEEL, 1.6, 0.1, 0, { seg: 8, ex: 0.9 });               // 战斗部连接杆
        CY(g, 0.21, 0.21, 0.55, "#5d6248", 2.05, 0.1, 0, { seg: 12, ex: 1 });           // 战斗部筒
        CO(g, 0.21, 0.8, "#6d7256", 2.7, 0.1, 0, { seg: 12, ex: 1.2 });                 // 锥形弹头
        CY(g, 0.03, 0.03, 0.22, DARKMETAL, 3.18, 0.1, 0, { seg: 6, ex: 1.3 });          // 引信尖
        B(g, 0.07, 0.3, 0.07, dark, 1.05, 0.38, 0, { ey: 0.8 });                        // 前瞄柱
        B(g, 0.2, 0.22, 0.06, dark, -0.35, 0.36, 0, { ey: 0.8 });                       // 后瞄框
        grip(g, -0.15, -0.05, dark, 0.5);                                               // 主握把
        B(g, 0.12, 0.36, 0.13, dark, 0.55, -0.2, 0, { rz: 0.15, ey: -0.7 });            // 前握把
        triggerGuard(g, 0.12, -0.18, dark);
        B(g, 0.3, 0.1, 0.2, dark, -1.35, 0.3, 0, { ey: 0.6 });                           // 肩托垫
        return { g: g, muzzle: muzzleRef(g, 3.3, 0.1) };
      }

      var BUILDERS = {
        pistol: function (w) { return buildPistol(w); },
        smg: function (w) { return buildMP5(w); },
        mp9: function (w) { return buildMP9(w, false); },
        shotgun: function (w) { return buildShotgun(w); },
        rifle: function (w) { return buildM4(w, false); },
        ak: function (w) { return buildAK(w); },
        sniper: function (w) { return buildAWM(w, false); },
        dmr: function (w) { return buildSVD(w); },
        lmg: function (w) { return buildM249(w); },
        frostmp9: function (w) { return buildMP9(w, true); },
        m4legend: function (w) { return buildM4(w, true); },
        awmlegend: function (w) { return buildAWM(w, true); },
        minigun: function (w) { return buildMinigun(w); },
        ironbreaker: function (w) { return buildIronbreaker(w); },
        rpg: function (w) { return buildRPG(w); }
      };

/* ===== 游戏额外三把：基于同源零件改造，保持同一美术语言 ===== */
function buildAA12(w) {
  const r = buildShotgun({ ...w, color: '#2d5a52' });
  const g = r.g;
  const steel = '#3f4a45', drumDark = '#1f2a27';
  CY(g, 0.34, 0.34, 0.3, steel, 0.16, -0.34, 0, { axis: 'z', seg: 14 }).name = 'factory-drum';
  CY(g, 0.14, 0.14, 0.34, drumDark, 0.16, -0.34, 0, { axis: 'z', seg: 12 }).name = 'factory-drum';
  B(g, 0.9, 0.14, 0.28, '#24443f', 0.05, 0.32, 0, { ey: 0.7 });               // 顶部导轨
  B(g, 0.2, 0.16, 0.2, drumDark, 0.4, 0.44, 0, { ey: 0.9 });                  // 红点
  return r;
}
function buildHK416(w) {
  const r = buildM4({ ...w, color: '#37424e' }, false);
  const g = r.g;
  B(g, 1.3, 0.08, 0.15, '#20272f', 0.05, 0.33, 0, { ey: 0.7 });               // 加高平顶导轨
  B(g, 0.22, 0.2, 0.22, '#1a1f24', 0.3, 0.47, 0, { ey: 0.9 }).name = 'factory-optic';
  CY(g, 0.05, 0.05, 0.05, '#ff6a4a', 0.3, 0.49, 0.12,
    { axis: 'z', seg: 8, mat: mat('#ff6a4a', 0.3, 0, { emissive: 0x8a1408 }) }).name = 'factory-optic';
  B(g, 0.16, 0.38, 0.17, '#20272f', -0.5, -0.13, 0, { rz: 0.18, ey: -0.7 }); // 斜前握把
  return r;
}
function buildBarrett(w) {
  const r = buildAWM({ ...w, color: '#5a5f45' }, false);
  const g = r.g;
  CY(g, 0.085, 0.085, 2.1, '#4b5140', 1.62, 0.12, 0, { seg: 10, ex: 0.8 });  // 加粗重型枪管
  muzzleBrake(g, 2.85, 0.12, 0.105, '#24271f');
  B(g, 0.42, 0.12, 0.3, '#3e4436', -0.85, 0.32, 0, { ey: 0.7 });             // 重型顶部提把
  B(g, 0.1, 0.4, 0.1, '#3e4436', -1.0, 0.16, 0, {});
  return { ...r, muzzle: muzzleRef(g, 3.08, 0.12) };
}
BUILDERS.aa12 = function (w) { return buildAA12(w); };
BUILDERS.hk416 = function (w) { return buildHK416(w); };
BUILDERS.barrett = function (w) { return buildBarrett(w); };

// Reuse the established low-poly parts, with distinct silhouettes for each family.
BUILDERS.m1911 = (w) => {
  const model = buildPistol(w);
  B(model.g, 1.28, 0.11, 0.21, shade(w.color, 1.4), 0.17, 0.21, 0, { ey: 0.9 });
  B(model.g, 0.21, 0.45, 0.25, '#754a30', -0.58, -0.46, 0, { rz: -0.32 });
  return model;
};
BUILDERS.revolver = (w) => {
  const g = new THREE.Group(), steel = shade(w.color, 1.4);
  B(g, 0.85, 0.28, 0.24, w.color, -0.25, 0.12, 0, {});
  CY(g, 0.24, 0.24, 0.45, steel, 0.01, 0.04, 0, { seg: 10 }).name = 'factory-cylinder';
  CY(g, 0.09, 0.09, 0.92, steel, 0.65, 0.15, 0, { seg: 10 });
  grip(g, -0.49, -0.08, '#7c5434', 0.55);
  triggerGuard(g, 0.01, -0.22, w.color);
  return { g, muzzle: muzzleRef(g, 1.12, 0.15) };
};
BUILDERS.s12k = (w) => {
  const model = buildAK(w, false);
  magFwd(model.g, .23, -.10, .54, .30, '#323d35', false);
  B(model.g, 0.88, 0.31, 0.28, w.color, 0.94, 0.11, 0, {});
  return model;
};
BUILDERS.mini14 = (w) => {
  const model = buildSVD(w);
  B(model.g, 1.25, 0.29, 0.29, '#9b7750', -0.8, -0.12, 0, {});
  B(model.g, 0.52, 0.12, 0.21, '#2f3334', 0.52, 0.38, 0, {});
  return model;
};
BUILDERS.sr25 = (w) => {
  const model = buildM4(w, false);
  CY(model.g, 0.115, 0.115, 0.86, '#263235', 0.05, 0.44, 0, { seg: 10 }).name = 'factory-optic';
  B(model.g, 0.68, 0.1, 0.32, '#5a635f', 1.2, -0.11, 0, {});
  return model;
};
function buildGrenadeLauncher(color: string, rotary: boolean) {
  const g = new THREE.Group(), dark = shade(color, 0.6);
  B(g, 0.86, 0.32, 0.31, rotary ? dark : '#856145', -0.92, 0.02, 0, { rz: 0.15 });
  B(g, 0.66, 0.32, 0.34, color, -0.21, 0.12, 0, {}).name = 'factory-load-port';
  CY(g, 0.15, 0.15, rotary ? 0.86 : 1.36, color, rotary ? 0.93 : 0.61, 0.16, 0, { seg: 12 });
  CY(g, 0.18, 0.18, 0.16, dark, 1.36, 0.16, 0, { seg: 12 });
  if (rotary) {
    CY(g, 0.38, 0.38, 0.58, dark, 0.32, -0.08, 0, { seg: 12 }).name = 'factory-cylinder';
    CY(g, 0.28, 0.28, 0.62, color, 0.32, -0.08, 0, { seg: 12 }).name = 'factory-cylinder';
  }
  grip(g, -0.32, -0.1, dark, 0.49);
  triggerGuard(g, -0.01, -0.16, dark);
  B(g, 0.16, 0.26, 0.11, dark, 0.7, 0.32, 0, {});
  return { g, muzzle: muzzleRef(g, 1.45, 0.16) };
}
BUILDERS.m79 = (w) => buildGrenadeLauncher(w.color, false);
BUILDERS.m32 = (w) => buildGrenadeLauncher(w.color, true);
// Glock：方正闭合套筒、无外露击锤；聚合物框架斜降，握把后倾并有防滑纹。
BUILDERS.glock = (w) => {
  const g = new THREE.Group();
  const polymer = '#626d70', slide = '#3c4548', steel = '#a1acad', dark = '#202527';
  profile(g, [[-.68,.13],[-.55,.08],[-.38,-.20],[-.22,-.32],[.04,-.31],[.17,-.12],[.55,-.10],[.78,-.16],[.78,-.02],[-.64,.04]], .30, polymer, -.15);
  B(g, .82, .10, .30, '#252c2e', .36, -.115, 0, {});
  profile(g, [[-.63,.13],[-.56,.34],[-.43,.40],[.61,.40],[.72,.32],[.72,.14],[.55,.10],[-.45,.10]], .32, slide, -.16);
  B(g, 1.10, .045, .24, '#171c1e', .06, .429, 0, {});                    // 平顶导轨
  B(g, .34, .018, .055, '#101416', .35, .32, .177, {});                   // 后端抛壳口
  B(g, .17, .018, .035, steel, .43, .326, .18, {});
  for (let i = 0; i < 5; i++) B(g, .035, .16, .018, '#4a5355', -.38 - i * .075, .23, .171, {});
  CY(g, .055, .055, .68, steel, .70, .19, 0, { seg: 12 });
  CY(g, .075, .075, .13, dark, 1.08, .19, 0, { seg: 12 });
  B(g, .055, .09, .08, slide, -.48, .44, 0, {}); B(g, .05, .075, .07, slide, .66, .44, 0, {});
  profile(g, [[-.57,-.14],[-.31,-.20],[-.17,-.36],[.00,-.80],[-.38,-.88],[-.53,-.73],[-.69,-.35]], .27, '#293134', -.135);
  B(g, .24, .52, .018, '#3e494c', -.39, -.52, .151, { rz: -.30 });
  for (let i = 0; i < 5; i++) B(g, .25, .022, .02, '#667174', -.39, -.31 - i * .105, .163, { rz: -.30 });
  B(g, .25, .07, .29, dark, -.36, -.87, 0, { rz: -.30 }).name = 'factory-magazine-cap';
  magFwd(g, -.27, -.15, .58, .145, '#202629', false);
  // 扳机护圈前部做斜坡和三角过渡，构件独立保留以免并入框架。
  B(g, .27, .055, .07, slide, .17, -.17, 0, { rz: -.22 });
  B(g, .12, .12, .065, slide, .06, -.13, 0, { rz: -.35 });
  sideGuard(g, .11, -.19, .19, slide, .36, .23);
  B(g, .14, .10, .09, '#b84b54', .97, .09, .18, {});
  return { g, muzzle: muzzleRef(g, 1.18, .19) };
};

// 烈日大口径左轮：重枪管與粗转轮有明显厚度，六个膛室与外露击锤清晰可见。
BUILDERS.magnum = (w) => {
  const g = new THREE.Group(), steel = '#a0a298', dark = '#454c4b', gripTone = '#76543a', brass = '#d4a34f';
  profile(g, [[-.66,.02],[-.55,.38],[-.35,.48],[.22,.38],[.38,.24],[.44,.04],[.18,-.12],[-.34,-.12],[-.60,-.02]], .39, dark, -.195);
  CY(g, .32, .32, .40, '#555b5a', -.06, .10, 0, { axis: 'z', seg: 18 }).name = 'factory-cylinder';
  for (const side of [-1, 1]) {
    CY(g, .30, .30, .028, steel, -.06, .10, side * .207, { axis: 'z', seg: 18 });
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + Math.PI / 6, x = -.06 + Math.cos(a) * .205, y = .10 + Math.sin(a) * .205;
      CY(g, .052, .052, .012, '#171b1c', x, y, side * .226, { axis: 'z', seg: 12 });
      const rim = new THREE.Mesh(new THREE.TorusGeometry(.056, .008, 6, 12), mat(brass, .45, .7));
      rim.position.set(x, y, side * .236); g.add(rim); reg(rim, 0, 0, 0);
    }
  }
  B(g, .68, .13, .37, steel, .46, .29, 0, {});
  CY(g, .145, .145, 1.28, steel, 1.18, .24, 0, { seg: 16 });              // 粗重长枪管
  CY(g, .18, .18, .17, dark, 1.90, .24, 0, { seg: 16 });
  B(g, 1.05, .105, .25, dark, 1.05, .045, 0, {});
  B(g, .09, .18, .10, brass, 1.89, .46, 0, {});                           // 高准星
  B(g, .13, .16, .13, dark, -.56, .42, 0, {});
  B(g, .20, .13, .16, dark, -.55, .48, 0, {});
  B(g, .15, .16, .12, steel, -.64, .55, 0, { rz: -.45 });                 // 外露击锤
  B(g, .12, .07, .11, steel, -.73, .61, 0, { rz: -.12 });
  profile(g, [[-.50,-.02],[-.30,-.08],[-.22,-.29],[-.38,-.88],[-.56,-.96],[-.76,-.84],[-.70,-.42]], .24, gripTone, -.12);
  B(g, .04, .57, .02, '#98704c', -.50, -.53, .132, { rz: .22 });
  B(g, .04, .57, .02, '#98704c', -.50, -.53, -.152, { rz: .22 });
  sideGuard(g, -.08, -.12, .23, dark, .39, .24);
  B(g, .065, .18, .07, steel, -.07, -.11, .26, { rz: -.18 }).name = 'factory-trigger';
  return { g, muzzle: muzzleRef(g, 2.02, .24) };
};

// 大黑星按 TT-33 轮廓：窄长滑套、细长枪管、外露击锤与陡倾握把。
BUILDERS.blackstar = (w) => {
  const g = new THREE.Group(), frame = '#555c5d', slide = '#788184', steel = '#b4bbba', dark = '#282e30';
  profile(g, [[-.66,.04],[-.54,.16],[-.42,.22],[.52,.13],[.68,.01],[.53,-.13],[.11,-.16],[-.02,-.27],[-.29,-.24],[-.43,-.10],[-.64,-.09]], .27, frame, -.135);
  profile(g, [[-.59,.14],[-.50,.38],[-.38,.43],[.78,.35],[.86,.27],[.84,.16],[.61,.12],[-.40,.14]], .30, slide, -.15, { metal: .58 });
  B(g, .78, .045, .20, '#414748', .31, .405, 0, {});
  B(g, .28, .025, .055, dark, .43, .29, .166, {});                        // 抛壳口
  for (let i = 0; i < 4; i++) B(g, .032, .16, .018, '#343a3b', -.34 - i * .075, .26, .157, {});
  CY(g, .071, .071, 1.18, steel, 1.10, .19, 0, { seg: 12 });              // 长细枪管
  CY(g, .09, .09, .12, dark, 1.71, .19, 0, { seg: 12 });
  B(g, .065, .12, .08, frame, -.47, .44, 0, {}); B(g, .05, .10, .07, frame, .82, .41, 0, {});
  B(g, .16, .11, .15, frame, -.56, .47, 0, {});
  B(g, .15, .16, .12, steel, -.64, .55, 0, { rz: -.45 });                 // 外露击锤
  B(g, .12, .07, .11, steel, -.73, .61, 0, { rz: -.12 });
  profile(g, [[-.49,-.10],[-.26,-.12],[-.17,-.32],[-.39,-.83],[-.60,-.91],[-.78,-.78],[-.67,-.33]], .24, '#34383a', -.12);
  profile(g, [[-.47,-.27],[-.29,-.25],[-.23,-.36],[-.42,-.75],[-.59,-.80],[-.67,-.70]], .02, '#744639', .132);
  B(g, .04, .42, .02, '#b04b37', -.47, -.53, .153, { rz: .38 });
  B(g, .04, .42, .02, '#b04b37', -.47, -.53, -.153, { rz: .38 });
  magFwd(g, -.35, -.16, .55, .14, '#252a2b', false);
  sideGuard(g, -.02, -.16, .19, dark, .35, .22);
  B(g, .055, .16, .065, steel, -.01, -.15, .22, { rz: -.10 }).name = 'factory-trigger';
  profile(g, [[.29,.34],[.48,.35],[.43,.31],[.67,.32],[.58,.27],[.75,.27],[.63,.23],[.31,.25]], .012, '#d34a32', .156);
  return { g, muzzle: muzzleRef(g, 1.79, .19) };
};
BUILDERS.scraplauncher = (w) => buildGrenadeLauncher(w.color, false);

// AUG：流线注塑式无托外壳、长管、提把式光学瞄具与贴腮枪托。
BUILDERS.aug = (w) => {
  const g = new THREE.Group(), body = '#68765c', dark = '#303a32', steel = '#87927a';
  profile(g, [[-2.18,.20],[-2.08,.43],[-1.83,.49],[-1.42,.43],[-1.05,.36],[-.47,.37],[.20,.33],[.77,.25],[.91,.10],[.75,-.16],[.27,-.23],[-.34,-.19],[-.84,-.12],[-1.55,-.13],[-2.12,-.02]], .46, body, -.23);
  B(g, .18, .57, .50, dark, -2.12, .17, 0, { rz: -.04 });
  profile(g, [[-2.02,.34],[-1.20,.32],[-.78,.26],[-.77,.16],[-1.94,.18]], .40, '#68735e', -.20);
  B(g, .70, .34, .48, '#485343', .55, .03, 0, {});
  for (let i = 0; i < 5; i++) B(g, .07, .28, .50, steel, .30 + i * .13, .02, 0, {});
  CY(g, .074, .074, 1.64, '#424a42', 1.65, .12, 0, { seg: 12 });
  CY(g, .11, .11, .20, dark, 2.55, .12, 0, { seg: 12 });
  B(g, .15, .48, .42, dark, -.10, .52, 0, { rz: -.06 });
  B(g, .15, .48, .42, dark, .82, .52, 0, { rz: .05 });
  B(g, .98, .12, .44, dark, .36, .75, 0, {});                             // 提把上梁
  B(g, .36, .24, .32, '#202722', .36, .53, 0, {}).name = 'factory-optic';
  CY(g, .09, .09, .035, '#a8c594', .36, .54, .174, { axis: 'z', seg: 12 });
  B(g, .22, .16, .04, '#344034', -.60, .15, .252, {});
  B(g, .12, .045, .035, '#a3a893', -.43, .13, .28, {});
  B(g, .18, .11, .34, steel, -.27, -.10, 0, {});
  sideGuard(g, -.02, -.16, .27, dark, .34, .22);
  const augGrip = grip(g, -.20, -.17, dark, .52); augGrip.position.z = .24;
  const augMag = magFwd(g, -.79, -.17, .77, .23, '#303a31', false);
  augMag.position.z = .25;
  B(g, .26, .07, .32, '#333c32', 1.15, .02, 0, {});
  return { g, muzzle: muzzleRef(g, 2.67, .12) };
};

// FAMAS：粗壮多边形机匣、长护木与高大的封闭提把罩，区别于圆润 AUG。
BUILDERS.famas = (w) => {
  const g = new THREE.Group(), body = '#5b6471', dark = '#323943', steel = '#8a96a4';
  profile(g, [[-2.18,.16],[-2.04,.48],[-1.68,.54],[-1.28,.46],[-.82,.40],[-.22,.43],[.42,.39],[1.08,.30],[1.34,.14],[1.12,-.19],[.55,-.26],[-.10,-.20],[-.71,-.15],[-1.38,-.09],[-2.10,-.02]], .54, body, -.27);
  B(g, .20, .60, .57, dark, -2.08, .18, 0, { rz: -.04 });
  profile(g, [[-1.70,.40],[-.88,.38],[-.58,.29],[-.60,.18],[-1.72,.19]], .50, '#5b626d', -.25);
  B(g, 1.12, .40, .55, '#414854', .73, .04, 0, {});
  for (let i = 0; i < 8; i++) B(g, .06, .34, .58, steel, .30 + i * .125, .05, 0, {});
  CY(g, .067, .067, 1.55, '#4b5159', 1.76, .13, 0, { seg: 12 });
  CY(g, .11, .11, .22, dark, 2.65, .13, 0, { seg: 12 });
  // 高拱、厚壁提把和封闭光学罩构成 FAMAS 的上方大轮廓。
  B(g, .22, .63, .49, dark, -.38, .58, 0, { rz: -.06 });
  B(g, .22, .63, .49, dark, .90, .58, 0, { rz: .05 });
  B(g, 1.40, .19, .51, dark, .27, .88, 0, {});
  B(g, .85, .08, .36, steel, .25, .77, .275, {});
  B(g, .34, .23, .32, '#20252c', .22, .56, .275, {}).name = 'factory-optic';
  CY(g, .085, .085, .04, '#b4c0ca', .22, .58, .45, { axis: 'z', seg: 12 });
  B(g, .50, .10, .38, dark, 1.22, -.22, 0, {});                           // 前护木底板
  B(g, .07, .52, .07, steel, 1.28, -.48, .16, { rz: -.18 });
  B(g, .07, .52, .07, steel, 1.28, -.48, -.16, { rz: -.18 });
  B(g, .24, .15, .045, '#343a43', -.63, .16, .294, {});
  B(g, .14, .045, .04, '#a2a9b2', -.44, .13, .30, {});
  B(g, .18, .11, .34, steel, -.25, -.12, 0, {});
  sideGuard(g, -.01, -.17, .30, dark, .35, .23);
  const famasGrip = grip(g, -.18, -.16, dark, .52); famasGrip.position.z = .28;
  const famasMag = magFwd(g, -.79, -.17, .82, .24, '#303641', false);
  famasMag.position.z = .28;
  return { g, muzzle: muzzleRef(g, 2.78, .13) };
};

// QBZ-95：均衡扁平机匣、提把照门、后置弯弹匣与带侧向槽的枪口制退器。
BUILDERS.qbz = (w) => {
  const g = new THREE.Group(), body = '#697754', dark = '#3a4435', steel = '#929c80';
  profile(g, [[-2.12,.17],[-2.00,.42],[-1.73,.47],[-1.34,.38],[-.86,.34],[-.18,.35],[.50,.30],[1.00,.20],[1.20,.08],[1.04,-.14],[.47,-.18],[-.14,-.14],[-.80,-.08],[-1.42,-.06],[-2.08,-.02]], .46, body, -.23);
  B(g, .17, .53, .48, dark, -2.03, .16, 0, { rz: -.04 });
  profile(g, [[-1.75,.35],[-.95,.33],[-.68,.25],[-.72,.16],[-1.78,.18]], .42, '#687258', -.21);
  B(g, .78, .32, .48, '#515b45', .76, .02, 0, {});
  for (let i = 0; i < 4; i++) B(g, .055, .28, .50, steel, .56 + i * .15, .01, 0, {});
  CY(g, .069, .069, 1.33, '#4a5145', 1.84, .12, 0, { seg: 12 });
  muzzleBrake(g, 2.61, .12, .10, dark);
  for (const side of [-1, 1]) {
    B(g, .17, .045, .018, '#171b18', 2.61, .15, side * .104, {});
    B(g, .17, .045, .018, '#171b18', 2.61, .09, side * .104, {});
  }
  B(g, .92, .10, .40, dark, .02, .39, 0, {});                            // 提把式瞄具桥
  B(g, .13, .25, .39, dark, -.39, .54, 0, { rz: -.03 });
  B(g, .13, .25, .39, dark, .43, .54, 0, { rz: .03 });
  B(g, .25, .19, .30, '#252c24', .02, .53, 0, {}).name = 'factory-optic';
  B(g, .07, .11, .09, steel, .02, .68, .16, {});
  B(g, .18, .10, .34, steel, -.28, -.12, 0, {});
  B(g, .24, .14, .04, '#394236', -.58, .15, .252, {});
  B(g, .11, .045, .035, '#a2a98d', -.41, .13, .28, {});
  B(g, .18, .10, .34, steel, -.28, -.12, 0, {});
  sideGuard(g, -.02, -.16, .27, dark, .35, .23);
  const qbzGrip = grip(g, -.20, -.16, dark, .51); qbzGrip.position.z = .24;
  profile(g, [[-.76,-.17],[-.54,-.18],[-.51,-.49],[-.34,-.81],[-.36,-.96],[-.58,-.92],[-.82,-.56]], .24, '#343d31', .12);
  B(g, .21, .06, .25, '#20271f', -.48, -.97, 0, {});                    // 弯弹匣底托
  B(g, .12, .11, .30, steel, 1.24, .12, 0, {});
  return { g, muzzle: muzzleRef(g, 2.79, .12) };
};
export const GUN_MOD_PARTS: Partial<Record<TuneType, string>> = {
  damage: '金色弹药标记',
  pierce: '钢色弹药标记',
  blast: '橙色弹头标记',
  cluster: '成组弹头标记',
  trigger: '金色扳机',
  rapid: '轻量枪机盖',
  bolt: '快拉把手',
  overload: '红色枪机盖',
  auto: '自动枪机盖',
  scope: '镜筒与双环座',
  drum: '宽体弹鼓',
  belt: '外露弹链',
  choke: '阶梯枪口套',
  stable: '防滑前握把',
  heavy: '加厚开槽护套',
  mag: '扩容供弹组件',
  match: '延长枪管与金色端环',
  quick: '快拔拉环',
};

const TUNE_STEEL = '#718d93';
const TUNE_FRAME = '#374950';
const TUNE_BRASS = '#ca9d54';

function removeParts(group: THREE.Group, names: string[]) {
  for (const part of [...group.children]) {
    if (!names.includes(part.name)) continue;
    part.traverse((child) => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
    group.remove(part);
  }
}

function partColor(part: THREE.Object3D | undefined, fallback: string) {
  let color: string | undefined;
  part?.traverse((node) => {
    if (!color && node instanceof THREE.Mesh && node.material instanceof THREE.MeshStandardMaterial) {
      color = '#' + node.material.color.getHexString();
    }
  });
  return color ?? fallback;
}

function addQuickRing(id: string, g: THREE.Group, part: THREE.Group) {
  const boxFeed = g.getObjectByName('factory-magazine');
  const drum = g.getObjectByName('tuning:drum') ?? g.getObjectByName('factory-drum');
  const side = g.getObjectByName('belt-tray') ?? g.getObjectByName('factory-side-feed');
  const cylinder = g.getObjectByName('factory-cylinder');
  const tube = g.getObjectByName('factory-tube');
  const port = g.getObjectByName('factory-load-port');
  const cap = g.getObjectByName('factory-magazine-cap');
  const feed = drum ?? side ?? boxFeed ?? cylinder ?? tube ?? port ?? cap;
  if (!feed) return;

  const bounds = new THREE.Box3().setFromObject(feed);
  const size = bounds.getSize(new THREE.Vector3());
  const anchor = bounds.getCenter(new THREE.Vector3());
  const profile = id === 'minigun' || drum ? 'round' : side || cylinder || port ? 'side' : 'base';
  anchor.y = bounds.min.y;
  if (boxFeed === feed) {
    const tip = new THREE.Box3().setFromObject(boxFeed.children.at(-1) ?? boxFeed);
    anchor.x = tip.getCenter(new THREE.Vector3()).x;
  }
  if (profile === 'side') anchor.z = feed.position.z < 0 ? bounds.min.z : bounds.max.z;
  if (tube === feed) {
    anchor.x = bounds.max.x - .18;
    if (g.getObjectByName('tuning:mag')) anchor.x += .43;
  }
  if (id === 'rpg' && port === feed) { anchor.x = 1.08; anchor.z = bounds.max.z; }

  const tone = partColor(feed, GUN_COLORS[id] ?? TUNE_FRAME);
  const radius = THREE.MathUtils.clamp(Math.max(size.z * .31, size.x * .15), .068, .14);
  const handle = new THREE.Group();
  handle.name = 'quick-draw-ring';
  handle.position.copy(anchor);
  part.add(handle);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * .23, 5, profile === 'round' ? 12 : 8),
    mat(shade(tone, 1.85), .45, .42));
  ring.position.y = -radius * .88;
  ring.scale.set(profile === 'round' ? 1 : .88, profile === 'side' ? .76 : 1.1, 1);
  if (profile === 'side') ring.rotation.y = Math.PI / 3;
  handle.add(ring);
}

function addTunings(id: string, gun: GunModel, mods: readonly TuneType[]) {
  const { group: g, muzzle } = gun;
  const x = muzzle?.position.x ?? 1.5;
  const y = muzzle?.position.y ?? 0.1;
  const magazine = g.getObjectByName('factory-magazine');
  const extended = mods.includes('mag');
  const anchorX = magazine?.position.x ?? 0.16;
  const anchorY = magazine?.position.y ?? -0.17;

  for (const mod of Object.keys(GUN_MOD_PARTS) as TuneType[]) {
    if (!mods.includes(mod) || (mod === 'mag' && (mods.includes('drum') || mods.includes('belt')))) continue;
    const part = new THREE.Group();
    part.name = `tuning:${mod}`;
    g.add(part);
    switch (mod) {
      case 'damage':
      case 'pierce':
      case 'blast':
      case 'cluster': {
        const marker = { damage: TUNE_BRASS, pierce: TUNE_STEEL, blast: '#d96f35', cluster: '#b99d67' }[mod];
        const pos = x - (mod === 'damage' ? .28 : mod === 'pierce' ? .45 : .72);
        CY(part, .13, .13, mod === 'cluster' ? .15 : .07, marker, pos, y, 0, { seg: 12 });
        if (mod === 'cluster') CY(part, .14, .14, .04, TUNE_FRAME, pos, y, 0, { seg: 12 });
        break;
      }
      case 'trigger':
        B(part, .06, .16, .08, TUNE_BRASS, .18, -.20, 0, { rz: -.3 });
        break;
      case 'rapid':
        B(part, .48, .06, .23, TUNE_STEEL, .05, y + .15, 0, {});
        break;
      case 'bolt':
        B(part, .10, .08, .31, TUNE_STEEL, -.13, y + .11, .14, {});
        B(part, .13, .10, .09, TUNE_BRASS, -.13, y + .11, .29, {});
        break;
      case 'overload':
      case 'auto':
        B(part, .42, .13, .28, mod === 'overload' ? '#a04c38' : TUNE_STEEL, -.22, y + .16, 0, {});
        break;
      case 'scope': {
        const former = g.getObjectByName('factory-optic');
        const height = Math.max(.64, (former?.position.y ?? .4) + .18);
        const center = former?.position.x ?? .04;
        removeParts(g, ['factory-optic']);
        scopeTube(part, center, height, 1.24, .15, TUNE_FRAME);
        for (const offset of [-.28, .28]) {
          CY(part, .17, .17, .07, TUNE_STEEL, center + offset, height, 0, { seg: 12 });
          B(part, .14, height - .36, .22, TUNE_FRAME, center + offset, (.25 + height - .11) * .5, 0, {});
        }
        break;
      }
      case 'drum': {
        removeParts(g, ['factory-magazine', 'factory-tube', 'factory-drum']);
        const radius = extended ? .51 : .43;
        const depth = extended ? .56 : .42;
        const center = anchorY - .29;
        B(part, .27, .29, .27, TUNE_FRAME, anchorX, anchorY - .07, 0, {});
        CY(part, radius, radius, depth, TUNE_FRAME, anchorX, center, 0, { axis: 'z', seg: 16 });
        for (const side of [-1, 1]) {
          CY(part, radius * .87, radius * .87, .05, TUNE_STEEL, anchorX, center, side * depth / 2, { axis: 'z', seg: 16 });
          CY(part, .16, .16, .06, TUNE_BRASS, anchorX, center, side * (depth / 2 + .03), { axis: 'z', seg: 10 });
        }
        break;
      }
      case 'belt': {
        removeParts(g, ['factory-magazine']);
        const width = extended ? .60 : .43;
        const length = extended ? 10 : 8;
        B(part, .54, .16, width, TUNE_FRAME, .20, -.28, .48, { ry: -.12 }).name = 'belt-tray';
        for (let i = 0; i < length; i++) {
          const f = i / (length - 1);
          const z = .18 + f * (extended ? .84 : .67);
          const height = .27 - f * .54 + Math.sin(f * Math.PI) * .06;
          CY(part, .043, .043, .25, TUNE_BRASS, .22 - f * .18, height, z, { seg: 8 });
          B(part, .09, .094, .10, TUNE_FRAME, .17 - f * .18, height, z, {});
        }
        break;
      }
      case 'choke':
        CY(part, .13, .13, .28, TUNE_FRAME, x - .03, y, 0, { seg: 12 });
        CY(part, .11, .11, .13, TUNE_STEEL, x + .14, y, 0, { seg: 12 });
        CY(part, .115, .115, .04, TUNE_BRASS, x + .205, y, 0, { seg: 12 });
        break;
      case 'stable': {
        const front = x * (id === 'minigun' ? .24 : .52);
        const height = id === 'minigun' ? -.36 : -.22;
        B(part, .34, .10, .34, TUNE_STEEL, front, height + .02, 0, {});
        B(part, .21, .43, .24, TUNE_FRAME, front - .05, height - .22, 0, { rz: -.23 });
        for (const dy of [-.10, -.20, -.30]) {
          B(part, .22, .043, .27, TUNE_STEEL, front + dy * .26, height + dy, 0, { rz: -.23 });
        }
        break;
      }
      case 'heavy': {
        const front = id === 'rpg' ? .92 : x - .35;
        const radius = id === 'rpg' ? .24 : .22;
        CY(part, radius - .035, radius - .035, .80, TUNE_FRAME, front, y, 0, { seg: 12 });
        for (const dx of [-.38, .38]) CY(part, radius + .035, radius + .035, .08, TUNE_STEEL, front + dx, y, 0, { seg: 12 });
        for (let i = 0; i < 8; i++) {
          const angle = i * Math.PI / 4;
          B(part, .70, .064, .06, TUNE_STEEL, front, y + Math.cos(angle) * radius,
            Math.sin(angle) * radius, { rx: angle });
        }
        break;
      }
      case 'mag': {
        const sideFeed = g.getObjectByName('factory-side-feed');
        const cylinders = g.children.filter((node) => node.name === 'factory-cylinder' || node.name === 'factory-drum');
        const cap = g.getObjectByName('factory-magazine-cap');
        if (magazine) {
          magazine.scale.y = 1.32;
        } else if (sideFeed) {
          sideFeed.scale.set(1.16, id === 'minigun' ? 1.16 : 1.28, 1.18);
        } else if (cylinders.length) {
          for (const node of cylinders) node.scale.multiplyScalar(1.16);
        } else if (id === 'shotgun') {
          const tone = partColor(g.getObjectByName('factory-tube'), DARKMETAL);
          CY(part, .056, .056, .49, tone, x - .26, y - .17, 0, { seg: 10 });
          CY(part, .066, .066, .05, shade(tone, .8), x - .02, y - .17, 0, { seg: 10 });
        } else if (id === 'rpg' || id === 'm79' || id === 'scraplauncher') {
          const tone = partColor(g.getObjectByName('factory-load-port'), DARKMETAL);
          CY(part, .10, .10, .54, tone, -.12, .09, .28, { seg: 10 });
          for (const dx of [-.16, .16]) CY(part, .117, .117, .06, shade(tone, .7), -.12 + dx, .09, .28, { seg: 10 });
        } else if (cap) {
          cap.scale.y = 3.2;
          cap.position.x -= .026;
          cap.position.y -= .072;
        }
        break;
      }
      case 'quick':
        addQuickRing(id, g, part);
        break;
      case 'match':
        CY(part, .086, .086, .65, TUNE_STEEL, x + .21, y, 0, { seg: 12 });
        CY(part, .105, .105, .058, TUNE_BRASS, x + .46, y, 0, { seg: 12 });
        CY(part, .084, .084, .085, TUNE_FRAME, x + .535, y, 0, { seg: 12 });
        break;
    }
  }
  if (muzzle && mods.includes('match')) muzzle.position.x += .58;
  else if (muzzle && mods.includes('choke')) muzzle.position.x += .23;
}

/** 统一入口：按武器 id 构建一把可独立放入场景的枪。 */
export function buildGunModel(id: string, mods: readonly TuneType[] = [], colorOverride?: string): GunModel {
  const def = { color: colorOverride || GUN_COLORS[id] || WEAPONS[id]?.color || GUN_COLORS.rifle };
  const build = BUILDERS[id] || BUILDERS.rifle;
  const built = build(def);
  // 展厅原函数返回 { g, muzzle, spin }；统一为对外接口 { group, ... }。
  const gun: GunModel = { group: built.g ?? built.group, muzzle: built.muzzle, spin: built.spin };
  if (mods.length) addTunings(id, gun, mods);
  return gun;
}

/** 该 id 是否有专属模型。 */
export function hasGunModel(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUILDERS, id);
}
