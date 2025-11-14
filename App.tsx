

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Layer, LayerOrGroup, LayerGroup } from './types';
import { generateLayersFromImage, removeBackgroundFromLayer } from './services/geminiService';
import Spinner from './components/Spinner';
import { EyeIcon, EyeOffIcon, UploadIcon, ChevronDownIcon, MagicWandIcon } from './components/icons';
import { writePsd, Layer as PSDLayer, LayerGroup as PSDLayerGroup } from 'ag-psd';

const checkImageIsCutout = (imageUrl: string): Promise<boolean> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const MAX_DIM = 100; // Check on a smaller canvas for performance
      const scale = Math.min(MAX_DIM / img.width, MAX_DIM / img.height, 1);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(false);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const transparentThreshold = 0.9;
      let transparentPixelCount = 0;
      let totalBorderPixels = 0;

      // Check top and bottom borders
      for (let x = 0; x < canvas.width; x++) {
        totalBorderPixels += 2;
        if (ctx.getImageData(x, 0, 1, 1).data[3] === 0) transparentPixelCount++;
        if (ctx.getImageData(x, canvas.height - 1, 1, 1).data[3] === 0) transparentPixelCount++;
      }

      // Check left and right borders
      for (let y = 1; y < canvas.height - 1; y++) {
        totalBorderPixels += 2;
        if (ctx.getImageData(0, y, 1, 1).data[3] === 0) transparentPixelCount++;
        if (ctx.getImageData(canvas.width - 1, y, 1, 1).data[3] === 0) transparentPixelCount++;
      }
      
      if (totalBorderPixels === 0) {
          resolve(false);
          return;
      }

      const transparentPercentage = transparentPixelCount / totalBorderPixels;
      resolve(transparentPercentage >= transparentThreshold);
    };
    img.onerror = () => resolve(false);
    img.src = imageUrl;
  });
};


const App: React.FC = () => {
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [originalImageUrl, setOriginalImageUrl] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerOrGroup[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isSpriteSheet, setIsSpriteSheet] = useState<boolean>(false);
  const [isCutout, setIsCutout] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [processingLayerIds, setProcessingLayerIds] = useState<Set<string>>(new Set());
  
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // State for drag and drop
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);

  // State for inline renaming
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  const isProcessing = isLoading || isExporting || processingLayerIds.size > 0;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      setOriginalFile(file);
      const imageUrl = URL.createObjectURL(file);
      setOriginalImageUrl(imageUrl);
      setLayers([]);
      setSelectedIds(new Set());
      setError(null);
      
      if (file.type === 'image/png' || file.type === 'image/webp') {
          checkImageIsCutout(imageUrl).then(setIsCutout);
      } else {
          setIsCutout(false);
      }

    } else {
      setError('Please upload a valid image file (JPG, PNG, GIF, WEBP).');
      setOriginalFile(null);
      setOriginalImageUrl(null);
    }
  };

  const handleGenerateClick = useCallback(async () => {
    if (!originalFile) {
      setError('Please upload an image first.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setSelectedIds(new Set());
    setLayers([]); // Clear previous layers immediately

    try {
        const layerGenerator = generateLayersFromImage(originalFile, isSpriteSheet, isCutout);
        const newLayers: Layer[] = [];
        for await (const layerData of layerGenerator) {
            const newLayer: Layer = {
                id: `${Date.now()}-${newLayers.length}`,
                type: 'layer',
                name: layerData.name,
                imageDataUrl: `data:image/png;base64,${layerData.image}`,
                isVisible: true,
            };
            newLayers.push(newLayer);
            setLayers([...newLayers]); // Update state with the new layer
        }
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'An unknown error occurred.');
    } finally {
      setIsLoading(false);
    }
  }, [originalFile, isSpriteSheet, isCutout]);

  const findItem = (id: string, items: LayerOrGroup[]): {item: LayerOrGroup | null, parent: LayerGroup | null} => {
    for(const item of items) {
        if(item.id === id) return {item, parent: null};
        if(item.type === 'group') {
            for(const child of item.layers) {
                if(child.id === id) return {item: child, parent: item};
            }
        }
    }
    return {item: null, parent: null};
  }

  const toggleLayerVisibility = (id: string) => {
    setLayers(prevLayers => {
        const newLayers = JSON.parse(JSON.stringify(prevLayers));
        const { item } = findItem(id, newLayers);
        if(item && item.type === 'layer') {
            item.isVisible = !item.isVisible;
        }
        return newLayers;
    });
  };

  const toggleGroupCollapsed = (id: string) => {
      setLayers(prevLayers => {
        const newLayers = JSON.parse(JSON.stringify(prevLayers));
        const { item } = findItem(id, newLayers);
        if(item && item.type === 'group') {
            item.isCollapsed = !item.isCollapsed;
        }
        return newLayers;
      });
  }
  
    const handleSelectItem = (id: string, isGroup: boolean) => {
        setSelectedIds(prev => {
            const newSelection = new Set(prev);
            const { item } = findItem(id, layers);

            if (isGroup && item?.type === 'group') {
                const areAllChildrenSelected = item.layers.every(l => newSelection.has(l.id));
                if (areAllChildrenSelected) {
                    item.layers.forEach(l => newSelection.delete(l.id));
                } else {
                    item.layers.forEach(l => newSelection.add(l.id));
                }
            } else {
                if (newSelection.has(id)) {
                    newSelection.delete(id);
                } else {
                    newSelection.add(id);
                }
            }
            return newSelection;
        });
    };
    
    const handleGroup = () => {
        if (selectedIds.size === 0) return;

        const newGroup: LayerGroup = {
            id: `group-${Date.now()}`,
            type: 'group',
            name: 'New Group',
            isCollapsed: false,
            layers: [],
        };
        const layersToGroup: Layer[] = [];
        const newLayersState: LayerOrGroup[] = [];

        let firstItemIndex = -1;

        // Pass 1: extract layers to be grouped and build the new layer state without them
        layers.forEach((item, index) => {
            if (item.type === 'layer') {
                if (selectedIds.has(item.id)) {
                    if(firstItemIndex === -1) firstItemIndex = index;
                    layersToGroup.push(item);
                } else {
                    newLayersState.push(item);
                }
            } else { // group
                const groupLayersToKeep = item.layers.filter(l => {
                    if (selectedIds.has(l.id)) {
                        if(firstItemIndex === -1) firstItemIndex = index;
                        layersToGroup.push(l);
                        return false;
                    }
                    return true;
                });

                if(groupLayersToKeep.length > 0){
                    newLayersState.push({...item, layers: groupLayersToKeep });
                }
            }
        });

        if(layersToGroup.length === 0) return;

        newGroup.layers = layersToGroup;
        
        // Insert the new group at the position of the first selected item
        const insertIndex = firstItemIndex === -1 ? 0 : firstItemIndex;
        newLayersState.splice(insertIndex, 0, newGroup);

        setLayers(newLayersState);
        setSelectedIds(new Set());
    };

    const handleUngroup = () => {
        const groupsToUngroupIds = new Set<string>();
        selectedIds.forEach(id => {
            const { parent } = findItem(id, layers);
            if(parent) groupsToUngroupIds.add(parent.id);
        });

        if (groupsToUngroupIds.size === 0) return;

        const newLayersState = layers.flatMap(item => {
            if (item.type === 'group' && groupsToUngroupIds.has(item.id)) {
                return item.layers;
            }
            return [item];
        });

        setLayers(newLayersState);
        setSelectedIds(new Set());
    };

    const dataUrlToImageData = (dataUrl: string): Promise<ImageData> => {
        return new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = image.width;
                canvas.height = image.height;
                const ctx = canvas.getContext('2d');
                if (!ctx) return reject(new Error("Could not get canvas context"));
                ctx.drawImage(image, 0, 0);
                resolve(ctx.getImageData(0, 0, image.width, image.height));
            };
            image.onerror = reject;
            image.src = dataUrl;
        });
    };

    const handleExportPSD = async () => {
        if (!originalImageUrl || layers.length === 0) return;
        setIsExporting(true);
        setError(null);

        try {
            const canvas = canvasRef.current;
            if(!canvas) throw new Error("Canvas not found");

            const psdChildren: (PSDLayer | PSDLayerGroup)[] = [];

            const processItems = async (items: LayerOrGroup[]) => {
                for(const item of items) {
                     if (item.type === 'layer') {
                        if(!item.isVisible) continue;
                        const imageData = await dataUrlToImageData(item.imageDataUrl);
                        psdChildren.unshift({
                            name: item.name,
                            imageData: imageData,
                        });
                     } else { // group
                        const groupLayers: PSDLayer[] = [];
                        for(const layer of item.layers) {
                            if(!layer.isVisible) continue;
                             const imageData = await dataUrlToImageData(layer.imageDataUrl);
                             groupLayers.unshift({
                                 name: layer.name,
                                 imageData: imageData,
                             });
                        }
                        if(groupLayers.length > 0) {
                            psdChildren.unshift({
                                name: item.name,
                                children: groupLayers,
                                opened: !item.isCollapsed,
                            })
                        }
                     }
                }
            }

            await processItems(layers);

            const psd = {
                width: canvas.width,
                height: canvas.height,
                children: psdChildren,
            };

            const buffer = writePsd(psd);
            const blob = new Blob([buffer], { type: 'application/vnd.adobe.photoshop' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            const fileName = originalFile?.name.replace(/\.[^/.]+$/, "") || 'generated';
            link.download = `${fileName}.psd`;
            link.click();

        } catch (err) {
            console.error(err);
            setError(err instanceof Error ? err.message : 'An unknown error occurred during PSD export.');
        } finally {
            setIsExporting(false);
        }
    };

    const handleRemoveLayerBackground = async (layerId: string) => {
        const { item: layer } = findItem(layerId, layers);
        if (!layer || layer.type !== 'layer') return;

        setProcessingLayerIds(prev => new Set(prev).add(layerId));
        setError(null);

        try {
            const base64Data = layer.imageDataUrl.split(',')[1];
            const newBase64Data = await removeBackgroundFromLayer(base64Data);

            setLayers(prevLayers => {
                const newLayers = JSON.parse(JSON.stringify(prevLayers));
                const { item: targetLayer } = findItem(layerId, newLayers);
                if (targetLayer && targetLayer.type === 'layer') {
                    targetLayer.imageDataUrl = `data:image/png;base64,${newBase64Data}`;
                }
                return newLayers;
            });

        } catch (err) {
            console.error(err);
            setError(err instanceof Error ? err.message : 'Failed to remove background.');
        } finally {
            setProcessingLayerIds(prev => {
                const newSet = new Set(prev);
                newSet.delete(layerId);
                return newSet;
            });
        }
    };

  // Drag and drop handlers
  const handleDragStart = (e: React.DragEvent<HTMLElement>, id: string) => {
    setDraggedItemId(id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent<HTMLElement>, id: string) => {
    e.preventDefault();
    if (draggedItemId && id !== draggedItemId) {
      if (id !== dragOverItemId) {
        setDragOverItemId(id);
      }
    }
  };

  const handleDragLeave = () => {
    setDragOverItemId(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>, dropTargetId: string) => {
    e.preventDefault();
    if (!draggedItemId || draggedItemId === dropTargetId) {
        setDraggedItemId(null);
        setDragOverItemId(null);
        return;
    }

    let draggedItem: LayerOrGroup | null = null;
    const newLayers: LayerOrGroup[] = JSON.parse(JSON.stringify(layers));

    // Remove dragged item
    let foundAndRemoved = false;
    for (let i = 0; i < newLayers.length; i++) {
        let item = newLayers[i];
        if (item.id === draggedItemId) {
            [draggedItem] = newLayers.splice(i, 1);
            foundAndRemoved = true;
            break;
        }
        if (item.type === 'group') {
            const layerIndex = item.layers.findIndex(l => l.id === draggedItemId);
            if (layerIndex !== -1) {
                [draggedItem] = item.layers.splice(layerIndex, 1);
                foundAndRemoved = true;
                break;
            }
        }
    }
    
    if(!draggedItem) return;

    // Insert dragged item
    let foundAndInserted = false;
    
    // Case 1: Drop onto a group
    const dropTargetInfo = findItem(dropTargetId, newLayers);
    if(draggedItem.type === 'layer' && dropTargetInfo.item?.type === 'group') {
        dropTargetInfo.item.layers.unshift(draggedItem);
        foundAndInserted = true;
    } else {
        // Case 2: Drop onto another item (layer or group) to reorder
        let insertionIndex = -1;
        let targetList: LayerOrGroup[] | Layer[] = newLayers;
        let parentGroup: LayerGroup | null = null;

        // Find the target list and index
        const { item: dropTarget, parent } = findItem(dropTargetId, newLayers);
        if (dropTarget) {
            parentGroup = parent;
            targetList = parent ? parent.layers : newLayers;
            insertionIndex = targetList.findIndex(i => i.id === dropTargetId);
        }

        if (insertionIndex !== -1) {
            targetList.splice(insertionIndex, 0, draggedItem as Layer & LayerGroup); // TS Hack
            foundAndInserted = true;
        }
    }

    if(foundAndInserted) {
        setLayers(newLayers);
    }
    
    setDraggedItemId(null);
    setDragOverItemId(null);
  };

  const handleDragEnd = () => {
    setDraggedItemId(null);
    setDragOverItemId(null);
  };

  // Handlers for renaming
  const handleStartEditing = (id: string) => {
    if (isProcessing) return;
    setEditingItemId(id);
  };

  const handleStopEditing = () => {
    setEditingItemId(null);
  };

  const handleItemNameChange = (id: string, newName: string) => {
    setLayers(prevLayers => {
        const newLayers = JSON.parse(JSON.stringify(prevLayers));
        const { item } = findItem(id, newLayers);
        if(item) {
            item.name = newName;
        }
        return newLayers;
    });
  };

  const handleRenameKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Escape') {
      handleStopEditing();
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const image = new Image();
    if (originalImageUrl) {
        image.src = originalImageUrl;
        image.onload = () => {
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;

            ctx.clearRect(0, 0, canvas.width, canvas.height);
            
            const allVisibleLayers = layers.flatMap(item => 
                item.type === 'layer' ? (item.isVisible ? [item] : []) : item.layers.filter(l => l.isVisible)
            );

            if (allVisibleLayers.length === 0 && layers.length === 0) {
                 ctx.drawImage(image, 0, 0);
            } else {
                 const layerImages = new Map<string, HTMLImageElement>();
                 let loadedCount = 0;
                 
                 const drawAllLayers = () => {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    allVisibleLayers.forEach(layer => {
                        if (layerImages.has(layer.id)) {
                             ctx.drawImage(layerImages.get(layer.id)!, 0, 0, canvas.width, canvas.height);
                        }
                    });
                 }
                 
                 if (allVisibleLayers.length === 0) {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    return;
                 }

                 allVisibleLayers.forEach(layer => {
                     const layerImage = new Image();
                     layerImage.src = layer.imageDataUrl;
                     layerImage.onload = () => {
                         layerImages.set(layer.id, layerImage);
                         loadedCount++;
                         if (loadedCount === allVisibleLayers.length) {
                             drawAllLayers();
                         }
                     };
                     layerImage.onerror = () => {
                        loadedCount++;
                        if (loadedCount === allVisibleLayers.length) {
                            drawAllLayers();
                        }
                     }
                 });
            }
        };
    } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

  }, [layers, originalImageUrl]);
  
  const renderLayer = (layer: Layer, isGrouped: boolean = false) => {
    const isDragging = draggedItemId === layer.id;
    const isDragOver = dragOverItemId === layer.id;
    const isEditing = editingItemId === layer.id;
    const isSelected = selectedIds.has(layer.id);
    const isLayerProcessing = processingLayerIds.has(layer.id);

    return (
        <li 
            key={layer.id}
            draggable={!isProcessing && !isEditing}
            onDragStart={(e) => handleDragStart(e, layer.id)}
            onDragOver={(e) => handleDragOver(e, layer.id)}
            onDragLeave={handleDragLeave}
            onDrop={(e) => handleDrop(e, layer.id)}
            onDragEnd={handleDragEnd}
            className={`group flex items-center justify-between bg-gray-700 p-2 rounded-md hover:bg-gray-600 transition-all duration-200 ${isGrouped ? 'ml-4' : ''} ${!isEditing ? 'cursor-move' : ''} ${isDragging ? 'opacity-50' : ''} ${isDragOver ? 'border-t-2 border-blue-500' : 'border-t-2 border-transparent'} ${isLayerProcessing ? 'opacity-60 pointer-events-none' : ''}`}
        >
            <div className="flex items-center space-x-3 flex-grow min-w-0">
                <input type="checkbox" checked={isSelected} onChange={() => handleSelectItem(layer.id, false)} disabled={isProcessing} className="form-checkbox h-4 w-4 text-blue-600 bg-gray-800 border-gray-600 rounded focus:ring-blue-500 hidden group-hover:block checked:block" />
                <div className="w-10 h-10 bg-gray-900 rounded-md overflow-hidden flex items-center justify-center flex-shrink-0">
                    <img src={layer.imageDataUrl} alt={layer.name} className="w-full h-full object-contain" />
                </div>
                {isEditing ? (
                    <input
                        type="text"
                        value={layer.name}
                        onChange={(e) => handleItemNameChange(layer.id, e.target.value)}
                        onBlur={handleStopEditing}
                        onKeyDown={handleRenameKeyDown}
                        autoFocus
                        className="text-sm font-medium text-gray-100 bg-gray-600 rounded px-2 py-1 w-full focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                ) : (
                    <span 
                        className="text-sm font-medium text-gray-300 truncate"
                        onDoubleClick={() => handleStartEditing(layer.id)}
                        title={layer.name}
                    >
                        {layer.name}
                    </span>
                )}
            </div>
            <div className="flex items-center flex-shrink-0 ml-2">
                {isLayerProcessing ? (
                     <div className="w-5 h-5 border-2 border-gray-500 border-t-blue-500 rounded-full animate-spin"></div>
                ) : (
                    <button onClick={() => handleRemoveLayerBackground(layer.id)} disabled={isProcessing} className="text-gray-400 hover:text-white disabled:text-gray-600 disabled:cursor-not-allowed">
                        <MagicWandIcon className="w-5 h-5" />
                    </button>
                )}
                <button onClick={() => toggleLayerVisibility(layer.id)} disabled={isProcessing} className="text-gray-400 hover:text-white ml-2 disabled:text-gray-600 disabled:cursor-not-allowed">
                    {layer.isVisible ? <EyeIcon className="w-5 h-5" /> : <EyeOffIcon className="w-5 h-5" />}
                </button>
            </div>
        </li>
    );
  }

  const renderGroup = (group: LayerGroup) => {
    const isDragging = draggedItemId === group.id;
    const isDragOver = dragOverItemId === group.id;
    const isEditing = editingItemId === group.id;
    
    return (
        <React.Fragment key={group.id}>
             <li 
                draggable={!isProcessing && !isEditing}
                onDragStart={(e) => handleDragStart(e, group.id)}
                onDragOver={(e) => handleDragOver(e, group.id)}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDrop(e, group.id)}
                onDragEnd={handleDragEnd}
                onDoubleClick={() => handleStartEditing(group.id)}
                className={`flex items-center justify-between bg-gray-800 p-2 rounded-md hover:bg-gray-700/80 transition-all duration-200 ${!isEditing ? 'cursor-move' : ''} ${isDragging ? 'opacity-50' : ''} ${isDragOver ? 'border-t-2 border-blue-500' : 'border-t-2 border-transparent'}`}
            >
                <div className="flex items-center space-x-3 flex-grow min-w-0">
                    <button onClick={() => toggleGroupCollapsed(group.id)} className="text-gray-400 hover:text-white">
                        <ChevronDownIcon className={`w-5 h-5 transition-transform ${group.isCollapsed ? '-rotate-90' : 'rotate-0'}`} />
                    </button>
                    {isEditing ? (
                        <input
                            type="text"
                            value={group.name}
                            onChange={(e) => handleItemNameChange(group.id, e.target.value)}
                            onBlur={handleStopEditing}
                            onKeyDown={handleRenameKeyDown}
                            autoFocus
                            className="text-sm font-bold text-gray-100 bg-gray-600 rounded px-2 py-1 w-full focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    ) : (
                        <span 
                            className="text-sm font-bold text-gray-200 truncate"
                            title={group.name}
                        >
                            {group.name}
                        </span>
                    )}
                </div>
                 <input type="checkbox" 
                    checked={group.layers.length > 0 && group.layers.every(l => selectedIds.has(l.id))}
                    onChange={() => handleSelectItem(group.id, true)} 
                    disabled={isProcessing}
                    className="form-checkbox h-4 w-4 text-blue-600 bg-gray-900 border-gray-600 rounded focus:ring-blue-500 ml-2" />
            </li>
            {!group.isCollapsed && group.layers.map(layer => renderLayer(layer, true))}
        </React.Fragment>
    )
  }

  return (
    <div className="min-h-screen bg-gray-900 text-white font-sans flex flex-col h-screen">
      <main className="flex-grow flex flex-row gap-0 h-full">
          {/* Controls Column */}
          <aside className="w-[400px] flex-shrink-0 flex flex-col bg-gray-800 shadow-lg overflow-hidden h-full">
            <div className='p-6 border-b border-gray-700/80'>
                 <h1 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-500">
                    AI Layer Generator
                 </h1>
            </div>
            {/* Source Image Section */}
            <div className="p-6 border-b border-gray-700/80">
                <h2 className="text-lg font-semibold text-gray-200 mb-4">Source Image</h2>
                <div className="mt-1">
                    <label htmlFor="file-upload" className="relative cursor-pointer w-full flex justify-center px-6 py-10 border-2 border-gray-600 border-dashed rounded-md hover:border-blue-400 transition-colors">
                        <div className="space-y-1 text-center">
                            <UploadIcon className="mx-auto h-12 w-12 text-gray-500" />
                             <span className="font-medium text-blue-400 hover:text-blue-300">{originalFile ? 'Change file' : 'Upload a file'}</span>
                            <p className="text-xs text-gray-500">PNG, JPG, GIF, WEBP</p>
                        </div>
                        <input id="file-upload" name="file-upload" type="file" className="sr-only" onChange={handleFileChange} accept="image/png, image/jpeg, image/gif, image/webp" />
                    </label>
                </div>

                {originalImageUrl && (
                    <div className="mt-4">
                        <p className="text-sm font-medium text-gray-300 mb-2">Preview:</p>
                        <img src={originalImageUrl} alt="Original upload" className="w-full h-auto rounded-md object-contain max-h-32 bg-gray-900/50 p-1" />
                    </div>
                )}

                <div className="relative flex items-start mt-6">
                    <div className="flex items-center h-5">
                        <input
                        id="isSpriteSheet"
                        name="isSpriteSheet"
                        type="checkbox"
                        checked={isSpriteSheet}
                        onChange={(e) => setIsSpriteSheet(e.target.checked)}
                        className="focus:ring-blue-500 h-4 w-4 text-blue-600 border-gray-500 rounded bg-gray-700"
                        />
                    </div>
                    <div className="ml-3 text-sm">
                        <label htmlFor="isSpriteSheet" className="font-medium text-gray-300">This is a sprite sheet</label>
                        <p className="text-gray-500">Check for better sprite separation.</p>
                    </div>
                </div>
                <div className="relative flex items-start mt-4">
                    <div className="flex items-center h-5">
                        <input
                        id="isCutout"
                        name="isCutout"
                        type="checkbox"
                        checked={isCutout}
                        onChange={(e) => setIsCutout(e.target.checked)}
                        className="focus:ring-blue-500 h-4 w-4 text-blue-600 border-gray-500 rounded bg-gray-700"
                        />
                    </div>
                    <div className="ml-3 text-sm">
                        <label htmlFor="isCutout" className="font-medium text-gray-300">Image is a cutout</label>
                        <p className="text-gray-500">Auto-detected. Uncheck if incorrect.</p>
                    </div>
                </div>
            </div>

            {/* Actions Section */}
            <div className="p-6 border-b border-gray-700/80">
                <button
                onClick={handleGenerateClick}
                disabled={!originalFile || isProcessing}
                className="w-full flex justify-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 focus:ring-blue-500 transition-all duration-200 ease-in-out transform hover:scale-105"
                >
                {isLoading ? 'Generating Layers...' : 'Generate Layers'}
                </button>
                {layers.length > 0 && (
                    <button
                        onClick={handleExportPSD}
                        disabled={isProcessing}
                        className="w-full flex justify-center mt-3 py-2 px-4 border border-blue-500/50 rounded-md shadow-sm text-sm font-medium text-blue-300 bg-blue-600/20 hover:bg-blue-600/40 disabled:bg-gray-600 disabled:text-gray-400 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 focus:ring-blue-500 transition-colors"
                    >
                       {isExporting ? 'Exporting PSD...' : 'Export as PSD'}
                    </button>
                )}
                {error && <p className="text-red-400 text-sm text-center mt-4">{error}</p>}
            </div>

            {/* Layers Panel Section */}
            <div className="flex-grow flex flex-col p-6 min-h-0">
                <div className="flex justify-between items-center mb-4">
                    <h2 className="text-lg font-semibold text-gray-200">Layers</h2>
                    {selectedIds.size > 0 && (
                        <div className="flex space-x-2">
                             <button onClick={handleGroup} disabled={isProcessing} className="text-xs bg-blue-600 hover:bg-blue-700 px-2 py-1 rounded disabled:bg-gray-600">Group</button>
                             <button onClick={handleUngroup} disabled={isProcessing} className="text-xs bg-gray-600 hover:bg-gray-500 px-2 py-1 rounded disabled:bg-gray-500">Ungroup</button>
                        </div>
                    )}
                </div>
                 {layers.length > 0 ? (
                    <ul className="flex-grow overflow-y-auto space-y-2 -mr-2 pr-2">
                        {layers.slice().reverse().map(item => {
                           if(item.type === 'group') {
                                return renderGroup(item);
                           }
                           return renderLayer(item);
                        })}
                    </ul>
                 ) : (
                    <div className="flex-grow flex items-center justify-center">
                        <p className="text-sm text-gray-500 text-center py-4">No layers generated yet.</p>
                    </div>
                 )}
            </div>
          </aside>
          
          {/* Canvas Column */}
          <section className="flex-grow flex items-center justify-center min-h-0 p-8 bg-gray-900">
              {isLoading && layers.length === 0 ? (
                  <div className="flex flex-col items-center space-y-4">
                      <Spinner />
                      <p className="text-gray-400">AI is analyzing your image...</p>
                  </div>
              ) : (
                <div className="w-full h-full flex items-center justify-center checkerboard rounded-lg">
                   {originalImageUrl ? (
                     <canvas ref={canvasRef} className="max-w-full max-h-full object-contain rounded-lg shadow-2xl" />
                   ) : (
                     <div className="text-center text-gray-500">
                        <UploadIcon className="mx-auto h-16 w-16" />
                        <p className="mt-2 font-semibold">Upload an image to get started</p>
                        <p className="text-sm">Your generated layers will appear here.</p>
                     </div>
                   )}
                </div>
              )}
          </section>
      </main>
    </div>
  );
};

export default App;
