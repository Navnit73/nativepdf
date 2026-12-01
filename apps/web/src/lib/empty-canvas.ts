// Empty browser/SSR shim so konva never attempts to load native node-canvas on SSR
const emptyCanvas = {};
export default emptyCanvas;
