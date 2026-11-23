#!/usr/bin/env python3
"""Generate the GB300 web LODs from the pinned, licensed NVIDIA OpenUSD stage.

Rasterize its visible surfaces in six orthographic views. The depth maps carve a
closed exterior volume. The matching color maps retain details finer than the
volume's cell size, such as the front grille and port patterns.
"""
from __future__ import annotations

import argparse
import math
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

import moderngl
import numpy as np
from PIL import Image
from pxr import Usd, UsdGeom, UsdShade
from scipy.ndimage import binary_closing, distance_transform_edt, maximum_filter
from skimage.measure import marching_cubes

from usd_to_glb import GlbBuilder, MatInfo, read_material, to_gltf_frame

MODEL = 'nvidia_dgx_gb300_simready'
SOURCE = 'GB300/simready_usd/gb300.usda'
DIRECTIONS = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
WEB_COLORS = {
    'gold_frame': (.48, .33, .174), 'silver': (.32, .30, .25),
    'metal_case': (.035, .037, .036), 'painted_metal_dark_gray': (.03, .034, .036),
}


@dataclass
class View:
    axes: np.ndarray
    half_extent: np.ndarray
    depth: np.ndarray
    rgba: np.ndarray


def sample_stage(source: Path):
    stage = Usd.Stage.Open(str(source))
    external = stage.GetPrimAtPath('/GB300/external')
    bounds = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ['default', 'render']).ComputeWorldBound(external).ComputeAlignedRange()
    lo, hi = np.array(bounds.GetMin()), np.array(bounds.GetMax())
    center = (lo + hi) / 2
    context = moderngl.create_standalone_context(backend='egl', require=330)
    context.enable(moderngl.DEPTH_TEST)
    program = context.program(vertex_shader="""#version 330
    uniform mat4 mvp; in vec3 position; out vec3 world;
    void main(){world=position; gl_Position=mvp*vec4(position,1.0);}
    """,fragment_shader="""#version 330
    in vec3 world; uniform vec3 color; uniform vec3 axis; out vec4 frag;
    void main(){
      vec3 n=normalize(cross(dFdx(world),dFdy(world)));
      float q=.55+.32*max(0.0,dot(n, normalize(vec3(1, -.45, .85))))+.13*abs(dot(n,axis));
      frag=vec4(pow(color*q,vec3(.4545)),1);
    }
    """)
    targets = []
    for direction in DIRECTIONS:
        axis = np.array(direction)
        horizontal = np.cross([0, 1, 0] if axis[2] else [0, 0, 1], axis)
        axes = np.array([horizontal, np.cross(axis, horizontal), axis])
        half = np.abs(axes) @ (hi - lo) / 2 + .004
        width, height = [max(64, math.ceil(span * 2000)) for span in half[:2]]
        color = context.texture((width, height), 4)
        depth = context.depth_texture((width, height))
        framebuffer = context.framebuffer(color, depth)
        framebuffer.use()
        framebuffer.clear(0, 0, 0, 0)
        world_to_view = np.eye(4)
        world_to_view[:3, :3] = axes
        world_to_view[:3, 3] = -axes @ center
        projection = np.diag([1 / half[0], 1 / half[1], -1 / half[2], 1])
        targets.append((framebuffer, color, depth, axes, half, (projection @ world_to_view).T.astype('f4').tobytes()))

    transforms = UsdGeom.XformCache()
    prims = iter(Usd.PrimRange(external, Usd.TraverseInstanceProxies()))
    for prim in prims:
        if prim.IsA(UsdShade.Material):
            prims.PruneChildren()
            continue
        if not prim.IsA(UsdGeom.Mesh) or prim.GetName() == 'void_mesh':
            continue
        imageable = UsdGeom.Imageable(prim)
        if imageable.ComputeVisibility() == 'invisible' or imageable.ComputePurpose() in ('guide', 'proxy'):
            continue
        mesh = UsdGeom.Mesh(prim)
        points = mesh.GetPointsAttr().Get()
        counts = mesh.GetFaceVertexCountsAttr().Get()
        indices = mesh.GetFaceVertexIndicesAttr().Get()
        if not points or not counts or not indices:
            continue
        positions = np.asarray(points, dtype='f4')
        transform = np.asarray(transforms.GetLocalToWorldTransform(prim), dtype='f4')
        positions = np.ascontiguousarray(positions @ transform[:3, :3] + transform[3, :3])
        indices = np.asarray(indices, dtype='u4')
        if not np.all(np.asarray(counts) == 3):
            offset = 0
            triangles = []
            for count in counts:
                triangles.extend((indices[offset], indices[offset + i], indices[offset + i + 1]) for i in range(1, count - 1))
                offset += count
            indices = np.asarray(triangles, dtype='u4')
        material, _ = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()
        info = read_material(material)
        program['color'].value = WEB_COLORS.get(info.name, info.base)
        position_buffer = context.buffer(positions)
        index_buffer = context.buffer(indices)
        vao = context.vertex_array(program, [(position_buffer, '3f', 'position')], index_buffer)
        for framebuffer, _, _, axes, _, matrix in targets:
            framebuffer.use()
            program['mvp'].write(matrix)
            program['axis'].value = tuple(float(d) for d in axes[2])
            vao.render(moderngl.TRIANGLES)
        vao.release()
        position_buffer.release()
        index_buffer.release()

    views = []
    for framebuffer, color, depth, axes, half, _ in targets:
        width, height = framebuffer.size
        rgba = np.frombuffer(color.read(), dtype=np.uint8).reshape(height, width, 4)
        world_depth = (1 - 2 * np.frombuffer(depth.read(), dtype=np.float32).reshape(height, width)) * half[2]
        if not np.any(rgba[..., 3]):
            raise RuntimeError('OpenUSD surface render returned an empty view')
        views.append(View(axes, half, np.where(rgba[..., 3], world_depth, -np.inf), rgba))
        framebuffer.release()
        color.release()
        depth.release()
    context.release()
    return views, center, lo[2]


def exterior_mesh(views, cell):
    limits = np.max([np.abs(view.axes).T @ view.half_extent for view in views], axis=0)
    grids = [np.arange(-limit - 3 * cell, limit + 3 * cell, cell, dtype='f4') for limit in limits]
    coordinates = np.meshgrid(*grids, indexing='ij', sparse=True)
    occupied = np.ones(tuple(map(len, grids)), dtype=bool)
    for view in views:
        height, width = view.depth.shape
        axes = view.axes
        dimensions = np.argmax(np.abs(axes), axis=1)
        x, y, normal = [coordinates[dimension] * axes[i, dimension] for i, dimension in enumerate(dimensions)]
        half = view.half_extent
        cols = np.clip(np.round((x / half[0] + 1) * width / 2 - .5).astype(int), 0, width - 1)
        rows = np.clip(np.round((y / half[1] + 1) * height / 2 - .5).astype(int), 0, height - 1)
        surface = maximum_filter(view.depth, size=max(3, round(cell * 1700)))
        occupied &= normal <= surface[rows, cols] + cell * .45
    occupied[[0, -1], :, :] = False
    occupied[:, [0, -1], :] = False
    occupied[:, :, [0, -1]] = False
    occupied = binary_closing(occupied)
    vertices, faces, _, _ = marching_cubes(occupied.astype('f4'), level=.5, spacing=(cell,) * 3, allow_degenerate=False)
    vertices += [grid[0] for grid in grids]
    faces = faces[:, ::-1]
    a, b, c = (vertices[faces[:, i]] for i in range(3))
    face_normals = np.cross(b - a, c - a)
    normals = np.zeros_like(vertices)
    for i in range(3):
        np.add.at(normals, faces[:, i], face_normals)
    normals /= np.maximum(np.linalg.norm(normals, axis=1)[:, None], 1e-12)
    surfaces = np.argmax(face_normals @ np.stack([view.axes[2] for view in views]).T, axis=1)
    return vertices, faces, normals, surfaces


def inside_service_bay(points, sign):
    # Cabinet-local coordinates. The recessed bay is one continuous projection,
    # including narrow walls around its ports and seams.
    return (sign * points[:, 0] > .36) & (abs(points[:, 1]) < .277) & (abs(points[:, 2]) < 1.15)


def write_lod(path, views, center, base, cell, texture_scale, quality):
    vertices, faces, normals, surfaces = exterior_mesh(views, cell)
    face_centers = vertices[faces].mean(1)
    for index, sign in enumerate((1, -1)):
        surfaces[inside_service_bay(face_centers, sign)] = index
    builder = GlbBuilder()
    for index, view in enumerate(views):
        visible_faces = faces[surfaces == index]
        if not len(visible_faces):
            continue
        used, local_indices = np.unique(visible_faces, return_inverse=True)
        points = vertices[used]
        uv = (points @ view.axes[:2].T / view.half_extent[:2] + 1) / 2
        uv[:, 1] = 1 - uv[:, 1]
        # Extend edge texels around the silhouette for mip filtering.
        _, nearest = distance_transform_edt(view.rgba[..., 3] == 0, return_indices=True)
        texture = Image.fromarray(view.rgba[nearest[0], nearest[1], :3][::-1])
        width, height = texture.size
        texture = texture.resize((round(width * texture_scale), round(height * texture_scale)), Image.Resampling.LANCZOS)
        encoded = BytesIO()
        texture.save(encoded, 'JPEG', quality=quality, subsampling=0, optimize=True)
        material = builder.add_material(MatInfo(f'SimReady surface {index + 1}', (1, 1, 1), 0, .78), encoded.getvalue())
        builder.materials[material]['doubleSided'] = False
        directions = normals[used].copy()
        if index < 2:
            axis = view.axes[2]
            bay = inside_service_bay(points, axis[0])
            directions[bay] = directions[bay] * .40 + axis * .60
            directions /= np.maximum(np.linalg.norm(directions, axis=1)[:, None], 1e-12)
        builder.add_primitive(to_gltf_frame(points + center, '+x', center, base),
                              to_gltf_frame(directions, '+x', np.zeros(3), 0.),
                              local_indices.reshape(-1, 3), material, uv)
    builder.write(path, path.stem, {'source': SOURCE, 'triangles': len(faces), 'front': '-Z',
                                    'method': 'OpenUSD exterior depth and color sampling'})
    print(f'{path.name} · {len(faces):,} triangles · {path.stat().st_size:,} bytes', flush=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--root', type=Path, required=True, help='Directory containing the NVIDIA GB300 source folder')
    cli.add_argument('--models', type=Path, required=True, help='Destination directory for GLB assets')
    args = cli.parse_args()
    args.models.mkdir(parents=True, exist_ok=True)
    views, center, base = sample_stage(args.root / SOURCE)
    write_lod(args.models / f'{MODEL}.glb', views, center, base, .007, 1., 92)
    write_lod(args.models / f'{MODEL}_lod1.glb', views, center, base, .024, .5, 82)


if __name__ == '__main__':
    main()
