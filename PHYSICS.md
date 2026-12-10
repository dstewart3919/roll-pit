# Roll Pit physics examples

Live scene: [dstewart3919.github.io/roll-pit](https://dstewart3919.github.io/roll-pit/). Source for the 3D examples is `src/components/rollpit/`.

The pill starts at the near end of the arena (positive Z). The gold ring is ahead. The wedge ramp is on the left. The back lot sits past that ramp, toward the back-left wall.

Narrowphase is Rapier. The 2D formulas in `src/lib/collision/` are a separate library and are not mounted in this scene.

## Shapes

| Example | Where | What it shows |
|---|---|---|
| Floor and walls | Whole arena | Static cuboids. High friction ground, low walls. |
| Tilted slab | Center, behind the ring | Fixed oriented box you can walk. |
| Balls | Dropped in continuously | Dynamic spheres, rolling friction, restitution. Drop adds eight more. |
| Big balls | Near the spawn corners and one overhead | Same collider, about 3× the usual radius. |
| Cubes | Scattered | Dynamic cuboids with CCD. |
| Fixed torus | Ahead of the ring, low | Compound of ball colliders around a ring. Not an analytic torus. |
| Rolling donut | Left of the gold ring, on its side | Dynamic compound torus with spin. |
| Tossed torus | Right-rear | Dynamic compound torus with translation and spin. |
| Gold ring | Center, ahead of spawn | Dynamic ring, translation locked, free rotation. Idle yaw spin. A shove adds torque. With no contact it lerps back to that spin. |
| Flat spinner | Floor, left of center | Kinematic oriented box, yaw only. |
| Upright spinner | Right of center | Kinematic oriented box, tall, yaw only. |
| Tumbling planks | Near the spinners | Dynamic oriented boxes with angular velocity. |
| Pyramids | Right of the ring, and one on the left | Convex hull. One is spinning. |
| Tetrahedron | Left of center | Convex hull, tumbling. |
| Cylinder | Left, near spawn | Dynamic cylinder on its side, rolling. |
| Cone | Further left | Dynamic cone. |
| Wedge ramp | Far left | Trimesh. The underside is a ceiling, not a floor. |
| Mound | Right-rear | Trimesh height from the same vertices as the visible mesh. |

## Pill

Kinematic capsule. Movement is a shape cast, not a dynamic rigid body.

| Behavior | What it shows |
|---|---|
| Skin and nudge | Small gap plus a normal nudge so slides do not stay sunk in a seam. |
| Slopes | Climbs up to about 48°. Steeper floors are walls. |
| Snap and autostep | Only while falling or standing. Both turn off during a jump. |
| Floor test | Grounded only on an upward face. A sideways edge is not a floor. |
| Ceiling | A downward face cancels upward speed instead of skating the underside. |
| Kinematic carry | Surface speed is kept only when the contact is a floor. Spinning edges do not drag the pill. |
| Ice | Low collider friction. Horizontal speed eases toward the stick instead of snapping. |
| Bounce | High restitution on a landing that started in the air. Walking onto the pad does not fire it. |
| One-way | The ledge collider is ignored until the feet are above its top. |

## Joints

| Example | Where | What it shows |
|---|---|---|
| Thread | Overhead, ahead of the ring | One rope joint (max distance) and a stretching quad. |
| Rope | Next to the thread | Rigid segments, spherical joints, light mass, slack. |
| Chain | Next to the rope | Same segments, revolute joints at the edge midpoints, heavier, chain texture. |
| Cloth | Left of the hangers | Grid of balls tied with rope joints. Top row is pinned. |
| Spring pair | Near spawn, left | Two balls on a spring joint. |
| Wall spring | Right of spawn | Prismatic joint plus a spring. Push the amber pad. |
| Seesaw | Back lot, behind the ramp | Revolute joint with angle limits. Weight on an end tips the plank. |

## Materials, filters, tunneling

| Example | Where | What it shows |
|---|---|---|
| Moving platform | Back lot, far left | Kinematic slab. Standing on it carries the pill. |
| Ice sheet | Back lot, pale slab | Friction near zero. |
| Bounce pad | Behind the ice, amber | Restitution near 1. Jump or drop onto it. |
| One-way ledge | Behind the seesaw | Dark underside, light top. Jump through from below. Balls use the same rule. |
| Sensor pad | In front of the gold ring | Overlap only. The pad lights when the pill enters. The character cast ignores sensors. |
| CCD pair | Right side, near spawn | Two fast shots at a thin wall. The light one has CCD. The dark one does not. |

## Not in the pit

These were considered and left out on purpose.

- Water, fluid, and volumetric soft bodies.
- A second broadphase. Rapier already uses a dynamic bounding-volume tree.
- Heightfield. The mound is a trimesh that matches the drawn mesh.
- Analytic torus. Rings are compounds of spheres.

## 2D library

`src/lib/collision/` and `src/lib/sim/` still implement the original Contact workbench. It is not on the pit route.

| Mode | Test |
|---|---|
| Radius | Distance against summed radii. Swept test is a quadratic. |
| AABB | Slab overlap. Swept test is ray versus an expanded box. |
| OBB | Separating axes. Time of impact is the latest axis entry. |
| Plane | Signed distance is a dot product. The plane is a sheet, not a half-space. |
| Triangle mesh | Barycentric dots inside the face, then the same radius test on edges. |

Discrete and continuous solvers both run. Discrete can tunnel. Continuous reports the first time of impact inside the step.
