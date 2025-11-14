export interface Layer {
  id: string;
  type: 'layer';
  name: string;
  imageDataUrl: string; // full data URL for display
  isVisible: boolean;
}

export interface LayerGroup {
    id: string;
    type: 'group';
    name: string;
    layers: Layer[];
    isCollapsed: boolean;
}

export type LayerOrGroup = Layer | LayerGroup;


export interface GeneratedLayer {
  name: string;
  image: string; // base64 encoded png data, without prefix
}
