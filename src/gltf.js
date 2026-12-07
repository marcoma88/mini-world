import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** 共用的模型载入器：模型用 meshopt 压缩过（npm run models），这里负责解压 */
export const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
