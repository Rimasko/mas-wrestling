import { AmbientLight, BoxGeometry, CircleGeometry, Color, DirectionalLight, Fog, Group, Mesh, MeshBasicMaterial, Scene } from 'three'
import { toon } from './mannequin.ts'

/** Размеры по правилам: помост 6×6 м, доска 2 м × 24 см. */
export function createArena(scene: Scene): void {
  scene.background = new Color('#1b2536')
  scene.fog = new Fog('#1b2536', 5, 13)

  scene.add(new AmbientLight('#b9c8e6', 1.5))
  const key = new DirectionalLight('#ffffff', 2.6)
  key.position.set(-2.5, 5, 2.5)
  scene.add(key)

  const flat = (color: string) => {
    const m = new MeshBasicMaterial({ color })
    m.userData.outlineParameters = { visible: false }
    return m
  }
  const arena = new Group()
  const ground = new Mesh(new CircleGeometry(14, 40), flat('#141c2a'))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.12
  arena.add(ground)

  const platform = new Mesh(new BoxGeometry(6, 0.1, 6), flat('#5d7391'))
  platform.position.y = -0.05
  arena.add(platform)
  const inner = new Mesh(new BoxGeometry(2.6, 0.004, 3), flat('#7089a8'))
  arena.add(inner)

  const wood = toon('#d9a760')
  const board = new Mesh(new BoxGeometry(2, 0.24, 0.05), wood)
  board.position.y = 0.12
  arena.add(board)
  for (const s of [-1, 1]) {
    const post = new Mesh(new BoxGeometry(0.08, 0.32, 0.34), toon('#8b5f34'))
    post.position.set(s * 1.04, 0.16, 0)
    arena.add(post)
  }
  scene.add(arena)
}
