"use client";
import { useState, useEffect, useRef } from "react";

const HeroSlider = ({ slides: initialSlides = [] }) => {
  const [slides, setSlides] = useState(initialSlides);
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const intervalRef = useRef(null);
  const [ratios, setRatios] = useState({});
  const [containerHeight, setContainerHeight] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [specialBannerLoaded, setSpecialBannerLoaded] = useState(false);

  const duration = 5000; // 5 sec per slide

  const visibleSlides = slides.filter(
    s => s.id !== 'special-cbps-banner' || specialBannerLoaded
  );

  const specialBanner = {
    id: 'special-cbps-banner',
    image_url: 'https://ccps.digifootprint.gov.in/static//uploads/2026/02/6c9d0a0db4e72f154983294f771a299e.jpg',
    link_url: 'https://ccps.digifootprint.gov.in/static//uploads/2026/02/6c9d0a0db4e72f154983294f771a299e.jpg',
    isSpecialBanner: false
  };

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const res = await fetch('/api/slider', { cache: 'no-store' });
        const data = res.ok ? (await res.json()) : [];
        const fetchedSlides = Array.isArray(data) ? data : [];
        
        if (mounted) {
          if (fetchedSlides.length > 0) {
            setSlides([specialBanner, ...fetchedSlides]);
          } else {
            setSlides([specialBanner]);
          }
        }
      } catch (e) {
        if (mounted) {
          setSlides(initialSlides.length > 0 ? [specialBanner, ...initialSlides] : [specialBanner]);
        }
      }
    }

    if (initialSlides.length > 0) {
      setSlides([specialBanner, ...initialSlides]);
    } else {
      load();
    }

    return () => { mounted = false; };
  }, [initialSlides]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // 🚀 AGGRESSIVE IMAGE PRELOADING & CACHING LOGIC
  useEffect(() => {
    if (!slides.length) return;

    slides.forEach((s, idx) => {
      if (!s.image_url) return;

      const img = new window.Image();
      if (idx === 0) {
        img.fetchPriority = "high";
      }

      img.onload = () => {
        const ratio =
          img.naturalWidth && img.naturalHeight
            ? img.naturalWidth / img.naturalHeight
            : 16 / 9;

        setRatios(prev => ({
          ...prev,
          [s.image_url]: ratio
        }));

        if (s.id === 'special-cbps-banner') {
          setSpecialBannerLoaded(true);
        }
      };

      img.onerror = () => {
        if (s.id === 'special-cbps-banner') {
          setSpecialBannerLoaded(false);
        }
      };

      img.src = s.image_url;
    });
  }, [slides]);

  // Compute container height
  useEffect(() => {
    const compute = () => {
      const active = slides[currentSlide];
      const ratio = active && ratios[active.image_url] ? ratios[active.image_url] : (16/9);
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const isMobile = vw < 768;
      const maxPx = (isMobile ? 0.60 : 0.70) * vh;
      const minPx = (isMobile ? 0.22 : 0.35) * vh;
      const ideal = vw / ratio;
      const clamped = Math.max(minPx, Math.min(maxPx, ideal));
      setContainerHeight(Math.round(clamped));
    };
    compute();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', compute);
      return () => window.removeEventListener('resize', compute);
    }
  }, [currentSlide, slides, ratios]);

  // Auto play logic
  useEffect(() => {
    if (!isPlaying || visibleSlides.length === 0) return;

    let start = Date.now();

    intervalRef.current = setInterval(() => {
      const timePassed = Date.now() - start;
      const percent = (timePassed / duration) * 100;

      if (percent >= 100) {
        setCurrentSlide(prev => (prev + 1) % visibleSlides.length);
        start = Date.now();
        setProgress(0);
      } else {
        setProgress(percent);
      }
    }, 50);

    return () => clearInterval(intervalRef.current);
  }, [isPlaying, currentSlide, visibleSlides.length]);

  const goToSlide = (index) => {
    setCurrentSlide(index);
    setProgress(0);
  };

  const goToPrevious = () => {
    if (!visibleSlides.length) return;
    setCurrentSlide(prev =>
      (prev - 1 + visibleSlides.length) % visibleSlides.length
    );
    setProgress(0);
  };

  const goToNext = () => {
    if (!visibleSlides.length) return;
    setCurrentSlide(prev =>
      (prev + 1) % visibleSlides.length
    );
    setProgress(0);
  };

  const togglePlayPause = () => {
    setIsPlaying((prev) => !prev);
    setProgress(0);
  };

  if (!slides.length) {
    return (
      <div className="relative w-full overflow-hidden h-[40vh] sm:h-[50vh] md:h-[50vh]">
        <div className="w-full h-full flex items-center justify-center bg-gray-100">
          <p className="text-gray-600">No slides available</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full overflow-hidden">
      <div className="relative w-full" suppressHydrationWarning style={{ height: mounted && containerHeight ? `${containerHeight}px` : undefined }}>
        {visibleSlides.map((s, index) => {
          const isActive = index === currentSlide;
          const SlideContent = s.isSpecialBanner ? (
            <img
              src={s.image_url}
              alt="cbps banner"
              id="_XOnE4iV7FWFXldrm"
              className="w-full h-full object-cover"
              style={{ cursor: 'pointer', display: 'block', width: '100%', height: '100%', margin: 0, padding: 0 }}
              {...(index === 0 ? { fetchPriority: "high", loading: "eager" } : { loading: "lazy" })}
              onLoad={(e) => {
                try {
                  if (typeof _done == 'undefined' || !_done) {
                    e.target.setAttribute('src', e.target.getAttribute('src') + '?' + Math.floor((Math.random() * 100) + 1));
                    window._done = true;
                  }
                } catch(err) {}
              }}
            />
          ) : (
            <img
              src={s.image_url}
              alt={`Slide ${index + 1}`}
              className="w-full h-full object-cover"
              {...(index === 0 ? { fetchPriority: "high", loading: "eager" } : { loading: "lazy" })}
            />
          );

          return (
            <div
              key={s.id ?? index}
              className={`absolute inset-0 transition-opacity duration-300 ${isActive ? 'opacity-100 z-[1]' : 'opacity-0 z-0 pointer-events-none'}`}
            >
              {s.link_url ? (
                <a href={s.link_url} target="_blank" rel="noopener noreferrer" className="block w-full h-full show_msg" aria-label={`Slide ${index + 1}`}>
                  {SlideContent}
                </a>
              ) : (
                <div className="block w-full h-full" aria-label={`Slide ${index + 1}`}>
                  {SlideContent}
                </div>
              )}
            </div>
          );
        })}

        {/* Left Arrow */}
        <button
          type="button"
          title="Previous Slide"
          aria-label="Previous Slide"
          className="absolute top-1/2 -translate-y-1/2 left-5 bg-[#150202] text-white border-0 w-10 h-10 md:w-9 md:h-9 cursor-pointer z-[5] p-0 flex items-center justify-center"
          onClick={goToPrevious}
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[22px] md:text-[24px]">
            chevron_left
          </span>
        </button>

        {/* Right Arrow */}
        <button
          type="button"
          title="Next Slide"
          aria-label="Next Slide"
          className="absolute top-1/2 -translate-y-1/2 right-5 bg-[#150202] text-white border-0 w-10 h-10 md:w-9 md:h-9 cursor-pointer z-[5] p-0 flex items-center justify-center"
          onClick={goToNext}
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[22px] md:text-[24px]">
            chevron_right
          </span>
        </button>

        {/* Indicators */}
        <div className="absolute bottom-2 right-44 z-[5]">
          <div className="relative flex items-center gap-2 px-3 py-3 rounded-full bg-[#dbe7ff] shadow-sm overflow-hidden">
            <div className="flex items-center gap-3 relative z-10">
              {visibleSlides.map((_, index) => (
                <button
                  key={index}
                  type="button"
                  aria-label={`Go to slide ${index + 1}`}
                  className={`w-2.5 h-2.5 cursor-pointer border-0 ${index === currentSlide ? 'bg-[#0f2a5b] rounded-none' : 'bg-[#7aa2ff] rounded-full'}`}
                  onClick={() => goToSlide(index)}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Play/Pause Button */}
        <button
          type="button"
          aria-label={isPlaying ? "Pause carousel" : "Play carousel"}
          className="absolute bottom-2 right-20 bg-[#150202] text-white border-0 w-9 h-9 md:w-9 md:h-9 rounded-full cursor-pointer z-[5] p-0 flex items-center justify-center"
          onClick={togglePlayPause}
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[20px] md:text-[22px]">
            {isPlaying ? 'pause' : 'play_arrow'}
          </span>
        </button>
      </div>
    </div>
  );
};

export default HeroSlider;