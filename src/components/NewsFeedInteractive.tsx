import React, { useState, useRef, useEffect } from 'react';
import {
  Image as ImageIcon,
  Upload,
  X,
  Heart,
  MessageCircle,
  Repeat,
  Share2,
  CheckCircle2,
  Sparkles,
  Layers,
  Maximize2,
  Sliders,
  Cpu,
  Eye,
  Clock,
  ArrowUpRight,
  ShieldCheck,
  Zap,
} from 'lucide-react';

export interface FeedPost {
  id: string;
  authorName: string;
  authorHandle: string;
  authorAvatar: string;
  authorRole: string;
  timestamp: string;
  content: string;
  tags: string[];
  imageUrl?: string;
  imageMeta?: {
    filename: string;
    originalSize: string;
    compressedSize: string;
    dimensions: string;
    format: string;
    s3Key: string;
    cdnUrl: string;
  };
  likes: number;
  liked: boolean;
  comments: number;
  reposts: number;
  isNew?: boolean;
}

const SAMPLE_DIAGRAMS = [
  {
    name: 'Distributed Feed Architecture',
    url: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&q=80',
    dimensions: '1200 x 800',
    size: '1.4 MB',
    compressed: '290 KB (WebP)',
  },
  {
    name: 'Redis Cluster & Storage Nodes',
    url: 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?auto=format&fit=crop&w=1200&q=80',
    dimensions: '1200 x 800',
    size: '1.8 MB',
    compressed: '320 KB (WebP)',
  },
  {
    name: 'Cloud Infrastructure & CDN Edges',
    url: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1200&q=80',
    dimensions: '1200 x 800',
    size: '2.1 MB',
    compressed: '410 KB (WebP)',
  },
  {
    name: 'High-Throughput Analytics Dashboard',
    url: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80',
    dimensions: '1200 x 780',
    size: '1.1 MB',
    compressed: '210 KB (WebP)',
  },
];

const INITIAL_POSTS: FeedPost[] = [
  {
    id: 'post-1',
    authorName: 'Alex Rivera',
    authorHandle: 'alex_architect',
    authorAvatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&h=150&q=80',
    authorRole: 'Principal Architect @ CloudScale',
    timestamp: '15m ago',
    content: 'Just deployed our hybrid Fan-out on Write + Read pipeline! Active users with < 25k followers get timeline caches in Redis; celebrity accounts (like @elonmusk) fan out on read to eliminate write amplification storms ⚡ Here is the topology:',
    tags: ['#SystemDesign', '#Redis', '#Architecture'],
    imageUrl: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&q=80',
    imageMeta: {
      filename: 'hybrid-fanout-topology.png',
      originalSize: '1.4 MB',
      compressedSize: '290 KB (WebP)',
      dimensions: '1200 x 800',
      format: 'image/webp',
      s3Key: 'media/users/u_42/hybrid-fanout-topology_1200w.webp',
      cdnUrl: 'https://cdn.example.com/media/users/u_42/hybrid-fanout-topology.webp',
    },
    likes: 142,
    liked: false,
    comments: 28,
    reposts: 19,
  },
  {
    id: 'post-2',
    authorName: 'Sarah Chen',
    authorHandle: 'sarah_infra',
    authorAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&h=150&q=80',
    authorRole: 'Staff SRE @ StreamGrid',
    timestamp: '1h ago',
    content: 'Pro tip for image uploads in social feeds: NEVER stream image bytes through your API Gateway or Node servers! Generate pre-signed S3 URLs on the backend, upload directly from the browser, and let an asynchronous S3 ObjectCreated event trigger your Lambda transcoding fleet 🎯',
    tags: ['#MediaPipeline', '#AWS', '#BestPractices'],
    imageUrl: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1200&q=80',
    imageMeta: {
      filename: 'direct-s3-upload-flow.png',
      originalSize: '2.1 MB',
      compressedSize: '410 KB (WebP)',
      dimensions: '1200 x 800',
      format: 'image/webp',
      s3Key: 'media/users/u_89/direct-s3-upload-flow.webp',
      cdnUrl: 'https://cdn.example.com/media/users/u_89/direct-s3-upload-flow.webp',
    },
    likes: 389,
    liked: true,
    comments: 45,
    reposts: 84,
  },
  {
    id: 'post-3',
    authorName: 'Marcus Vance',
    authorHandle: 'marcus_db',
    authorAvatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=150&h=150&q=80',
    authorRole: 'Database Lead',
    timestamp: '3h ago',
    content: 'Benchmarks are in: Sharding our Post table by author_id with composite clustering key (author_id, created_at DESC) reduced our p99 query latency from 320ms down to 18ms across 2.5 Billion stored timeline items.',
    tags: ['#Cassandra', '#PostgreSQL', '#Scalability'],
    likes: 95,
    liked: false,
    comments: 14,
    reposts: 8,
  },
];

export const NewsFeedInteractive: React.FC = () => {
  const [posts, setPosts] = useState<FeedPost[]>(INITIAL_POSTS);
  const [newPostContent, setNewPostContent] = useState('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedImageMeta, setSelectedImageMeta] = useState<{
    filename: string;
    originalSize: string;
    compressedSize: string;
    dimensions: string;
    format: string;
  } | null>(null);
  const [autoCompress, setAutoCompress] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStep, setUploadStep] = useState<number>(0);
  const [filter, setFilter] = useState<'all' | 'images' | 'architecture'>('all');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [inspectPost, setInspectPost] = useState<FeedPost | null>(null);
  const [showRealtimePill, setShowRealtimePill] = useState(false);
  const [showSamplePicker, setShowSamplePicker] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Trigger realtime notification after 8 seconds
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowRealtimePill(true);
    }, 8000);
    return () => clearTimeout(timer);
  }, []);

  const handleMergeRealtimePosts = () => {
    const freshPost: FeedPost = {
      id: `post-fresh-${Date.now()}`,
      authorName: 'Elena Rostova',
      authorAvatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=150&h=150&q=80',
      authorHandle: 'elena_ml',
      authorRole: 'Recommendation Lead',
      timestamp: 'Just now',
      content: '⚡ Our real-time feed ranking model is now utilizing lightweight two-pass candidate generation: 500 candidates fetched from Redis → lightweight GBDT filters to 50 → Heavy Transformer scores top 20 in 35ms.',
      tags: ['#ML', '#FeedRanking', '#Recommendation'],
      likes: 42,
      liked: false,
      comments: 6,
      reposts: 4,
      isNew: true,
    };
    setPosts(prev => [freshPost, ...prev]);
    setShowRealtimePill(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const originalKb = Math.round(file.size / 1024);
    const compressedKb = Math.round(originalKb * 0.24); // ~76% savings

    const reader = new FileReader();
    reader.onload = event => {
      const result = event.target?.result as string;
      setSelectedImage(result);

      // Create an image object to get dimensions
      const img = new Image();
      img.onload = () => {
        setSelectedImageMeta({
          filename: file.name,
          originalSize: `${originalKb > 1024 ? (originalKb / 1024).toFixed(1) + ' MB' : originalKb + ' KB'}`,
          compressedSize: `${compressedKb > 1024 ? (compressedKb / 1024).toFixed(1) + ' MB' : compressedKb + ' KB'} (WebP)`,
          dimensions: `${img.width} x ${img.height}`,
          format: file.type || 'image/jpeg',
        });
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
    setShowSamplePicker(false);
  };

  const handleSelectSampleDiagram = (sample: typeof SAMPLE_DIAGRAMS[0]) => {
    setSelectedImage(sample.url);
    setSelectedImageMeta({
      filename: `${sample.name.toLowerCase().replace(/\s+/g, '-')}.webp`,
      originalSize: sample.size,
      compressedSize: sample.compressed,
      dimensions: sample.dimensions,
      format: 'image/webp',
    });
    setShowSamplePicker(false);
  };

  const handleRemoveImage = () => {
    setSelectedImage(null);
    setSelectedImageMeta(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePublishPost = async () => {
    if (!newPostContent.trim() && !selectedImage) return;

    setIsUploading(true);
    setUploadStep(1);

    // Step 1: Request Pre-signed S3 URL
    await new Promise(r => setTimeout(r, 450));
    setUploadStep(2);

    // Step 2: Binary stream upload to S3
    await new Promise(r => setTimeout(r, 650));
    setUploadStep(3);

    // Step 3: Transcoding & BlurHash event
    await new Promise(r => setTimeout(r, 500));
    setUploadStep(4);

    // Step 4: Finalize & Publish
    await new Promise(r => setTimeout(r, 350));

    const newPostId = `post-${Date.now()}`;
    const newPost: FeedPost = {
      id: newPostId,
      authorName: 'System Architect (You)',
      authorHandle: 'you_engineer',
      authorAvatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&h=150&q=80',
      authorRole: 'System Design Candidate',
      timestamp: 'Just now',
      content: newPostContent || (selectedImage ? 'Uploaded new system architecture design artifact.' : ''),
      tags: ['#Architecture', '#MediaPipeline', '#CloudScale'],
      imageUrl: selectedImage || undefined,
      imageMeta: selectedImageMeta
        ? {
            ...selectedImageMeta,
            s3Key: `media/users/u_candidate/${selectedImageMeta.filename}`,
            cdnUrl: `https://cdn.example.com/media/users/u_candidate/${selectedImageMeta.filename}`,
          }
        : undefined,
      likes: 1,
      liked: true,
      comments: 0,
      reposts: 0,
      isNew: true,
    };

    setPosts(prev => [newPost, ...prev]);
    setNewPostContent('');
    setSelectedImage(null);
    setSelectedImageMeta(null);
    setIsUploading(false);
    setUploadStep(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleToggleLike = (postId: string) => {
    setPosts(prev =>
      prev.map(p => {
        if (p.id === postId) {
          const nextLiked = !p.liked;
          return {
            ...p,
            liked: nextLiked,
            likes: nextLiked ? p.likes + 1 : Math.max(0, p.likes - 1),
          };
        }
        return p;
      })
    );
  };

  const filteredPosts = posts.filter(post => {
    if (filter === 'images') return !!post.imageUrl;
    if (filter === 'architecture') return post.tags.some(t => t.toLowerCase().includes('architecture') || t.toLowerCase().includes('redis'));
    return true;
  });

  return (
    <div id="interactive-newsfeed-simulator" className="w-full max-w-4xl mx-auto my-6 space-y-6">
      {/* Top Banner / Simulator Header */}
      <div className="p-5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-highlight)]/40 shadow-xl relative overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--accent)] text-[var(--bg-primary)] tracking-wide uppercase">
                Interactive Simulator
              </span>
              <span className="flex items-center gap-1 text-xs text-[var(--text-secondary)] font-mono">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Direct S3 Pre-signed Upload Pipeline
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              News Feed Timeline & Media Uploader
            </h2>
            <p className="text-xs text-[var(--text-muted)] max-w-2xl">
              Create a new post with image uploading. Experience the real-world distributed media flow: client-side pre-compression, pre-signed S3 URL upload, asynchronous transcoding, and optimistic feed publication.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-secondary)] bg-[var(--bg-tertiary)] px-3 py-2 rounded-xl border border-[var(--border)]">
            <Cpu className="w-4 h-4 text-[var(--accent)]" />
            <span>Active Posts: <strong className="text-[var(--text-primary)]">{posts.length}</strong></span>
          </div>
        </div>
      </div>

      {/* Realtime New Posts Notification Pill */}
      {showRealtimePill && (
        <div className="flex justify-center animate-bounce">
          <button
            onClick={handleMergeRealtimePosts}
            className="flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--accent)] text-[var(--bg-primary)] text-xs font-bold shadow-lg hover:opacity-90 transition-all cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>1 new post from followed engineers — Click to load</span>
          </button>
        </div>
      )}

      {/* CREATE NEW POST / COMPOSER CARD */}
      <div className="p-5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] shadow-md space-y-4">
        <div className="flex items-center gap-3">
          <img
            src="https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&h=150&q=80"
            alt="You"
            className="w-10 h-10 rounded-full object-cover ring-2 ring-[var(--accent)]/50"
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-[var(--text-primary)]">System Architect (You)</span>
              <span className="text-xs text-[var(--text-muted)] font-mono">@you_engineer</span>
            </div>
            <span className="text-[11px] text-[var(--accent)] font-medium">Post Composer with Image Upload</span>
          </div>
        </div>

        {/* Text Input */}
        <textarea
          value={newPostContent}
          onChange={e => setNewPostContent(e.target.value)}
          placeholder="What's happening in your system? Share an update, diagram, or architectural decision..."
          rows={3}
          className="w-full bg-[var(--bg-tertiary)]/60 text-[var(--text-primary)] text-sm rounded-xl p-3.5 border border-[var(--border)] focus:outline-none focus:border-[var(--accent)] transition-all resize-none placeholder-[var(--text-muted)]"
        />

        {/* Image Preview Area */}
        {selectedImage && (
          <div className="relative rounded-xl border border-[var(--border-highlight)] bg-[var(--bg-tertiary)] p-3 space-y-3">
            <div className="relative overflow-hidden rounded-lg max-h-72 flex items-center justify-center bg-black/40">
              <img
                src={selectedImage}
                alt="Upload preview"
                className="max-h-72 w-auto object-contain rounded-lg shadow-md"
              />
              <button
                onClick={handleRemoveImage}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 hover:bg-black text-white hover:text-red-400 transition-all shadow-lg"
                title="Remove image"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Image Metadata & Compression Specs */}
            {selectedImageMeta && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--bg-secondary)] text-xs border border-[var(--border)] font-mono">
                <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span className="font-medium text-[var(--text-primary)] truncate max-w-[200px]">
                    {selectedImageMeta.filename}
                  </span>
                  <span>({selectedImageMeta.dimensions})</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[var(--text-muted)] line-through">
                    {selectedImageMeta.originalSize}
                  </span>
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <Zap className="w-3 h-3" />
                    {selectedImageMeta.compressedSize}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sample Diagram Picker Drawer */}
        {showSamplePicker && (
          <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg-tertiary)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Choose a realistic system architecture diagram:
              </span>
              <button
                onClick={() => setShowSamplePicker(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SAMPLE_DIAGRAMS.map((sample, i) => (
                <button
                  key={i}
                  onClick={() => handleSelectSampleDiagram(sample)}
                  className="group flex flex-col gap-1 p-1.5 rounded-lg border border-[var(--border)] hover:border-[var(--accent)] bg-[var(--bg-secondary)] text-left transition-all"
                >
                  <img
                    src={sample.url}
                    alt={sample.name}
                    className="w-full h-16 object-cover rounded-md group-hover:scale-[1.02] transition-transform"
                  />
                  <span className="text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] truncate">
                    {sample.name}
                  </span>
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">
                    {sample.size}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Upload Pipeline Stepper (Active during publish) */}
        {isUploading && (
          <div className="p-3.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--bg-tertiary)] space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between text-[var(--accent)] font-bold">
              <span className="flex items-center gap-2">
                <Cpu className="w-4 h-4 animate-spin" />
                Executing Distributed Media Upload Pipeline...
              </span>
              <span>Step {uploadStep} of 4</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${(uploadStep / 4) * 100}%` }}
              />
            </div>
            <div className="text-[11px] text-[var(--text-muted)] space-y-1 pt-1">
              <p className={uploadStep >= 1 ? 'text-emerald-400 flex items-center gap-1.5' : 'opacity-40'}>
                <CheckCircle2 className="w-3.5 h-3.5" /> 1. Request Pre-signed S3 Upload URL from API Gateway (Exp: 5 min)
              </p>
              <p className={uploadStep >= 2 ? 'text-emerald-400 flex items-center gap-1.5' : 'opacity-40'}>
                <CheckCircle2 className="w-3.5 h-3.5" /> 2. Direct binary PUT stream to Object Storage (Bypassing API servers)
              </p>
              <p className={uploadStep >= 3 ? 'text-emerald-400 flex items-center gap-1.5' : 'opacity-40'}>
                <CheckCircle2 className="w-3.5 h-3.5" /> 3. Async S3 ObjectCreated Event → Transcoder Worker (WebP & BlurHash)
              </p>
              <p className={uploadStep >= 4 ? 'text-emerald-400 flex items-center gap-1.5' : 'opacity-40'}>
                <CheckCircle2 className="w-3.5 h-3.5" /> 4. Feed Timeline DB & Redis Cache publication completed!
              </p>
            </div>
          </div>
        )}

        {/* Composer Controls & Upload Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border)]/60">
          <div className="flex items-center gap-2">
            {/* Hidden File Input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
            />

            {/* Select Image Button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-tertiary)] hover:bg-[var(--bg-tertiary)]/80 text-[var(--text-primary)] border border-[var(--border)] transition-all cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Upload Image File</span>
            </button>

            {/* Quick Sample Diagram Button */}
            <button
              type="button"
              onClick={() => setShowSamplePicker(prev => !prev)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-tertiary)] hover:bg-[var(--bg-tertiary)]/80 text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border)] transition-all cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Pick Architecture Sample</span>
            </button>

            {/* Auto-compression Toggle */}
            <label className="hidden sm:flex items-center gap-2 text-[11px] text-[var(--text-muted)] cursor-pointer select-none ml-2">
              <input
                type="checkbox"
                checked={autoCompress}
                onChange={e => setAutoCompress(e.target.checked)}
                className="rounded accent-[var(--accent)]"
              />
              <span>Auto-compress (WebP)</span>
            </label>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={isUploading || (!newPostContent.trim() && !selectedImage)}
              onClick={handlePublishPost}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--bg-primary)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
            >
              {isUploading ? (
                <>
                  <Cpu className="w-3.5 h-3.5 animate-spin" />
                  <span>Uploading...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Publish to Feed</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* FEED FILTER BAR */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setFilter('all')}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
              filter === 'all'
                ? 'bg-[var(--accent)] text-[var(--bg-primary)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]'
            }`}
          >
            All Updates ({posts.length})
          </button>
          <button
            onClick={() => setFilter('images')}
            className={`flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-medium transition-all ${
              filter === 'images'
                ? 'bg-[var(--accent)] text-[var(--bg-primary)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>With Images Only ({posts.filter(p => !!p.imageUrl).length})</span>
          </button>
          <button
            onClick={() => setFilter('architecture')}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
              filter === 'architecture'
                ? 'bg-[var(--accent)] text-[var(--bg-primary)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]'
            }`}
          >
            Architecture & Scale
          </button>
        </div>

        <span className="text-[11px] font-mono text-[var(--text-muted)] hidden sm:inline">
          Cursor pagination: limit=20
        </span>
      </div>

      {/* POSTS LIST (FEED) */}
      <div className="space-y-4">
        {filteredPosts.map(post => (
          <article
            key={post.id}
            className={`p-5 rounded-2xl bg-[var(--bg-secondary)] border transition-all ${
              post.isNew
                ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/30 shadow-lg'
                : 'border-[var(--border)] hover:border-[var(--border-highlight)]'
            }`}
          >
            {/* Author Header */}
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3">
                <img
                  src={post.authorAvatar}
                  alt={post.authorName}
                  className="w-10 h-10 rounded-full object-cover ring-1 ring-[var(--border)]"
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-[var(--text-primary)]">
                      {post.authorName}
                    </span>
                    <span className="text-xs text-[var(--text-muted)] font-mono">
                      @{post.authorHandle}
                    </span>
                    {post.isNew && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        New
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {post.authorRole}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] font-mono">
                <Clock className="w-3.5 h-3.5" />
                <span>{post.timestamp}</span>
              </div>
            </div>

            {/* Post Content */}
            <p className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap mb-3">
              {post.content}
            </p>

            {/* Tags */}
            {post.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-3.5">
                {post.tags.map((tag, tIdx) => (
                  <span
                    key={tIdx}
                    className="text-xs font-mono text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            {/* Image Display */}
            {post.imageUrl && (
              <div className="mb-4 rounded-xl overflow-hidden border border-[var(--border)] bg-black/30 relative group">
                <div
                  className="cursor-pointer overflow-hidden max-h-[460px] flex items-center justify-center"
                  onClick={() => setLightboxImage(post.imageUrl!)}
                >
                  <img
                    src={post.imageUrl}
                    alt="Post media"
                    className="w-full h-auto object-cover max-h-[460px] group-hover:scale-[1.01] transition-transform duration-200"
                    loading="lazy"
                  />
                </div>

                {/* Image Overlay Controls */}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => setLightboxImage(post.imageUrl!)}
                    className="p-1.5 rounded-lg bg-black/75 hover:bg-black text-white text-xs backdrop-blur-xs flex items-center gap-1"
                    title="Expand image"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                  {post.imageMeta && (
                    <button
                      onClick={() => setInspectPost(post)}
                      className="px-2 py-1.5 rounded-lg bg-black/75 hover:bg-black text-white text-[11px] font-mono backdrop-blur-xs flex items-center gap-1"
                      title="Inspect CDN & S3 metadata"
                    >
                      <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>S3 / CDN Spec</span>
                    </button>
                  )}
                </div>

                {/* Edge Cache Badge */}
                {post.imageMeta && (
                  <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-xs border border-white/10 text-[10px] font-mono text-gray-300 flex items-center gap-2">
                    <span className="flex items-center gap-1 text-emerald-400">
                      <Zap className="w-3 h-3" />
                      CDN Edge Hit
                    </span>
                    <span>•</span>
                    <span>{post.imageMeta.compressedSize}</span>
                    <span>•</span>
                    <span>{post.imageMeta.dimensions}</span>
                  </div>
                )}
              </div>
            )}

            {/* Engagement Action Bar */}
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] border-t border-[var(--border)]/60 pt-3">
              <button
                onClick={() => handleToggleLike(post.id)}
                className={`flex items-center gap-1.5 transition-colors cursor-pointer ${
                  post.liked ? 'text-[var(--danger)] font-bold' : 'hover:text-[var(--danger)]'
                }`}
              >
                <Heart className={`w-4 h-4 ${post.liked ? 'fill-[var(--danger)]' : ''}`} />
                <span>{post.likes}</span>
              </button>

              <button className="flex items-center gap-1.5 hover:text-[var(--accent)] transition-colors cursor-pointer">
                <MessageCircle className="w-4 h-4" />
                <span>{post.comments}</span>
              </button>

              <button className="flex items-center gap-1.5 hover:text-emerald-400 transition-colors cursor-pointer">
                <Repeat className="w-4 h-4" />
                <span>{post.reposts}</span>
              </button>

              <button className="flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer">
                <Share2 className="w-4 h-4" />
                <span className="hidden sm:inline">Share</span>
              </button>

              {post.imageMeta && (
                <button
                  onClick={() => setInspectPost(post)}
                  className="text-[11px] font-mono text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Media Spec</span>
                </button>
              )}
            </div>
          </article>
        ))}
      </div>

      {/* LIGHTBOX MODAL */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-5xl max-h-[90vh]">
            <img
              src={lightboxImage}
              alt="Expanded view"
              className="max-h-[85vh] max-w-full object-contain rounded-xl shadow-2xl"
            />
            <button
              onClick={() => setLightboxImage(null)}
              className="absolute -top-3 -right-3 p-2 rounded-full bg-gray-900 text-white hover:text-red-400 border border-gray-700 shadow-xl"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* MEDIA SPEC / ARCHITECTURE MODAL */}
      {inspectPost && inspectPost.imageMeta && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectPost(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-highlight)] p-6 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-[var(--accent)]" />
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  Media Pipeline & Storage Telemetry
                </h3>
              </div>
              <button
                onClick={() => setInspectPost(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 font-mono text-xs">
              <div className="p-2.5 rounded-lg bg-[var(--bg-tertiary)] space-y-1">
                <span className="text-[10px] text-[var(--text-muted)] uppercase">Object Storage (S3 Key)</span>
                <p className="text-[var(--text-primary)] break-all">{inspectPost.imageMeta.s3Key}</p>
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--bg-tertiary)] space-y-1">
                <span className="text-[10px] text-[var(--text-muted)] uppercase">Edge CDN URL</span>
                <p className="text-[var(--accent)] break-all">{inspectPost.imageMeta.cdnUrl}</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-lg bg-[var(--bg-tertiary)]">
                  <span className="text-[10px] text-[var(--text-muted)] uppercase">Original Size</span>
                  <p className="text-[var(--text-primary)] font-bold">{inspectPost.imageMeta.originalSize}</p>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--bg-tertiary)]">
                  <span className="text-[10px] text-[var(--text-muted)] uppercase">Compressed WebP</span>
                  <p className="text-emerald-400 font-bold">{inspectPost.imageMeta.compressedSize}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-lg bg-[var(--bg-tertiary)]">
                  <span className="text-[10px] text-[var(--text-muted)] uppercase">Dimensions</span>
                  <p className="text-[var(--text-primary)]">{inspectPost.imageMeta.dimensions}</p>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--bg-tertiary)]">
                  <span className="text-[10px] text-[var(--text-muted)] uppercase">Cache Header</span>
                  <p className="text-[var(--text-primary)]">max-age=31536000, immutable</p>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[var(--accent)]/10 border border-[var(--accent)]/30 text-xs text-[var(--text-secondary)] space-y-1">
              <span className="font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                Why this architecture scales:
              </span>
              <p className="text-[11px] leading-relaxed">
                By generating unique content-addressable S3 keys, media assets can be cached at CloudFront/Cloudflare edges forever (<code className="text-[var(--accent)] font-mono">immutable</code>), saving 99%+ of origin egress costs.
              </p>
            </div>

            <button
              onClick={() => setInspectPost(null)}
              className="w-full py-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--border)] text-xs font-semibold text-[var(--text-primary)] transition-all"
            >
              Close Telemetry
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
