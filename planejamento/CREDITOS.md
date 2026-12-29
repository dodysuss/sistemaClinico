# Créditos

Esta pasta é uma adaptação de [Estética facial 3D](https://github.com/wolverine307mda/estetica-facial-3d), de Mario de Domingo, sob licença [MIT](LICENSE).
Mudanças: textos em português do Brasil, ligação com a ficha do paciente (`src/app/ponte.ts`), cores do sistema e retirada da cabeça de exemplo.

Quem só usa o sistema não precisa mexer aqui: a ferramenta já vem pronta em `public/planejamento`. Para mudar algo nela: `npm ci`, `npm test` e `npm run build` dentro desta pasta.

## Cabeza de porcelana

- **Obra:** «Female Head Sculpt»
- **Autor:** [Aconear](https://sketchfab.com/Aconear)
- **Origen:** https://sketchfab.com/3d-models/female-head-sculpt-ae24c33594a046519014fdc78758a8ec
- **Licencia:** [Creative Commons Atribución 4.0 Internacional (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
- **Archivo:** `public/figuras3d/cabeza-v1.bin` (glTF binario)
- **Cambios:**
  - se quitaron la esfera y los planos extra;
  - las mallas se unieron y soldaron;
  - se reorientó (Y arriba, cara a +Z, simetría en X = 0, 2 unidades de alto);
  - se hizo simétrico;
  - se simplificó a 125 000 triángulos con normales suaves;
  - se le puso material blanco liso y se guardó sin compresión.

  El detalle está en o repositório original.

El modelo **no** está bajo la licencia MIT del código: se redistribuye bajo CC BY 4.0. Si lo usas, mantén esta atribución.

## Cabeza base del paciente

- **Obra:** GNM Head 3.0
- **Autor:** Google
- **Origen:** https://huggingface.co/google/gnm-v3
- **Licencia:** [Apache 2.0](licencias/apache-2.0.txt)
- **Archivo:** `public/figuras3d/busto-v1.bin`
- **Cambios:**
  - solo la piel: sin dientes, lengua ni globos de los ojos;
  - 100 modos de identidad y los gestos de ojos y boca, pasados a enteros;
  - colocada en el marco de «Female Head Sculpt», con el punto de aquella que corresponde a cada vértice;
  - los 468 puntos de MediaPipe, situados con la tabla `head_dense_468.txt`, publicada por pundirmr en un gist de GitHub.

## Bibliotecas

- [three.js](https://threejs.org) (MIT): la escena 3D, `GLTFLoader` y `OrbitControls`.
- [Angular](https://angular.dev) (MIT).
- [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) (Apache 2.0): `@mediapipe/tasks-vision`, el detector de puntos de la cara y el recorte. Su motor (`vision_wasm_internal.*`) se sirve con la aplicación desde `node_modules`.
- **Modelos «Face Landmarker» y «Selfie Multiclass»** de Google ([puntos de la cara](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) · [recorte](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter), con sus fichas y condiciones): incluídos em `public/figuras3d/modelos/`, servidos pelo próprio sistema (Apache 2.0).
