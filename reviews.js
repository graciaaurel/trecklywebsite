const REVIEW_DATABASE_NAME = 'treckly-reviews';
const REVIEW_STORE_NAME = 'reviews';
const REVIEW_MAX_PHOTOS = 3;
const REVIEW_MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const customerReviewImageUrls = [];
let editingCustomerReview = null;

function openReviewDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(REVIEW_DATABASE_NAME, 1);

        request.onupgradeneeded = () => {
            request.result.createObjectStore(REVIEW_STORE_NAME, { keyPath: 'id', autoIncrement: true });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Penyimpanan ulasan tidak dapat dibuka.'));
        request.onblocked = () => reject(new Error('Penyimpanan ulasan sedang digunakan oleh tab lain. Tutup tab tersebut lalu coba lagi.'));
    });
}

function getReviewProducts(review) {
    const products = Array.isArray(review.products) ? review.products : [review.product];
    return products.filter((product) => typeof product === 'string' && product.length > 0);
}

function saveCustomerReview(review) {
    return openReviewDatabase().then((database) => new Promise((resolve, reject) => {
        const transaction = database.transaction(REVIEW_STORE_NAME, 'readwrite');
        const store = transaction.objectStore(REVIEW_STORE_NAME);
        if (review.id === undefined) {
            store.add(review);
        } else {
            store.put(review);
        }
        transaction.oncomplete = () => {
            database.close();
            resolve();
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('Ulasan gagal disimpan ke browser.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('Penyimpanan ulasan dibatalkan.'));
        };
    }));
}

function deleteCustomerReview(id) {
    return openReviewDatabase().then((database) => new Promise((resolve, reject) => {
        const transaction = database.transaction(REVIEW_STORE_NAME, 'readwrite');
        transaction.objectStore(REVIEW_STORE_NAME).delete(id);
        transaction.oncomplete = () => {
            database.close();
            resolve();
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('Ulasan gagal dihapus dari browser.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('Penghapusan ulasan dibatalkan.'));
        };
    }));
}

function loadCustomerReviews() {
    return openReviewDatabase().then((database) => new Promise((resolve, reject) => {
        const transaction = database.transaction(REVIEW_STORE_NAME, 'readonly');
        const request = transaction.objectStore(REVIEW_STORE_NAME).getAll();
        let reviews = [];

        request.onsuccess = () => {
            reviews = request.result;
        };
        transaction.oncomplete = () => {
            database.close();
            reviews.sort((first, second) => second.createdAt.localeCompare(first.createdAt));
            resolve(reviews);
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('Ulasan lokal gagal dibaca.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('Pembacaan ulasan dibatalkan.'));
        };
    }));
}

function clearReviewPhotoPreviews(previewContainer) {
    customerReviewImageUrls.forEach((url) => URL.revokeObjectURL(url));
    customerReviewImageUrls.length = 0;
    previewContainer.replaceChildren();
}

function createReviewPhotoButton(imageUrl, altText, title) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'customer-review-photo-open';
    button.setAttribute('aria-label', `Buka foto: ${title || altText}`);
    button.setAttribute('aria-haspopup', 'dialog');

    const image = document.createElement('img');
    image.src = imageUrl;
    image.alt = altText;
    image.title = title;
    button.appendChild(image);
    return button;
}

function initializeReviewPhotoViewer() {
    const modal = document.createElement('div');
    modal.id = 'customerReviewPhotoModal';
    modal.className = 'modal fade customer-review-photo-modal';
    modal.tabIndex = -1;
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('aria-labelledby', 'customerReviewPhotoModalTitle');
    modal.innerHTML = `
        <div class="modal-dialog modal-dialog-centered modal-xl">
            <div class="modal-content">
                <div class="modal-header border-0 pb-0">
                    <h2 class="modal-title fs-5 text-white" id="customerReviewPhotoModalTitle">Foto Ulasan</h2>
                    <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Tutup"></button>
                </div>
                <div class="modal-body text-center pt-2">
                    <img class="customer-review-photo-full" alt="">
                    <p class="customer-review-photo-caption small text-white-50 mt-2 mb-0"></p>
                </div>
            </div>
        </div>`;
    document.body.appendChild(modal);

    const modalImage = modal.querySelector('.customer-review-photo-full');
    const modalCaption = modal.querySelector('.customer-review-photo-caption');
    modal.addEventListener('hidden.bs.modal', () => {
        modalImage.removeAttribute('src');
        modalCaption.textContent = '';
    });

    document.addEventListener('click', (event) => {
        const button = event.target instanceof Element ? event.target.closest('.customer-review-photo-open') : null;
        if (!button) {
            return;
        }

        const image = button.querySelector('img');
        if (!image) {
            return;
        }

        modalImage.src = image.src;
        modalImage.alt = image.alt;
        modalCaption.textContent = image.title || image.alt;
        bootstrap.Modal.getOrCreateInstance(modal).show();
    });
}

function renderReviewPhotoPreviews(input, previewContainer, errorContainer) {
    clearReviewPhotoPreviews(previewContainer);
    errorContainer.textContent = '';

    const files = Array.from(input.files);
    const hasInvalidFile = files.some((file) => !file.type.startsWith('image/') || file.size > REVIEW_MAX_PHOTO_SIZE);
    if (files.length > REVIEW_MAX_PHOTOS || hasInvalidFile) {
        errorContainer.textContent = 'Pilih maksimal 3 foto dan pastikan ukuran setiap foto tidak lebih dari 5 MB.';
        input.value = '';
        return;
    }

    files.forEach((file) => {
        const url = URL.createObjectURL(file);
        customerReviewImageUrls.push(url);
        previewContainer.appendChild(createReviewPhotoButton(url, `Pratinjau ${file.name}`, file.name));
    });
}

function updateReviewStars(inputs, previewRating) {
    const selectedInput = document.querySelector('input[name="review-rating"]:checked');
    const selectedRating = selectedInput ? Number(selectedInput.value) : 0;
    const activeRating = previewRating || selectedRating;

    inputs.forEach((input) => {
        input.closest('.review-star').classList.toggle('is-filled', Number(input.value) <= activeRating);
    });
}

function createCustomerReviewCard(review) {
    const column = document.createElement('article');
    column.className = 'col-md-6 col-xl-4';
    const products = getReviewProducts(review);
    const primaryProduct = products[0] || review.product || '';

    const card = document.createElement('div');
    card.className = 'review-card h-100';

    const product = document.createElement('div');
    product.className = 'review-product';

    const productDetails = document.createElement('div');
    const productName = document.createElement('h3');
    productName.className = 'h6 fw-bold mb-1';
    productName.textContent = products.join(' · ') || primaryProduct;

    const rating = document.createElement('div');
    rating.className = 'review-rating';
    rating.setAttribute('role', 'img');
    rating.setAttribute('aria-label', `Rating ${review.rating} dari 5 bintang`);

    const stars = document.createElement('span');
    stars.setAttribute('aria-hidden', 'true');
    stars.textContent = `${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}`;

    const ratingValue = document.createElement('strong');
    ratingValue.textContent = `${Number(review.rating).toFixed(1)}`;

    rating.append(stars, ratingValue);
    productDetails.append(productName, rating);
    product.appendChild(productDetails);

    const quote = document.createElement('blockquote');
    quote.className = 'review-quote mb-3';
    quote.textContent = `“${review.message}”`;

    const author = document.createElement('div');
    author.className = 'review-author customer-review-author';
    const avatar = document.createElement('span');
    avatar.className = 'customer-review-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = review.name.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase();

    const authorDetails = document.createElement('span');
    const authorName = document.createElement('strong');
    authorName.textContent = review.name;
    const authorLabel = document.createElement('small');
    authorLabel.textContent = `Ulasan pelanggan · ${new Date(review.createdAt).toLocaleDateString('id-ID')}`;
    authorDetails.append(authorName, authorLabel);
    author.append(avatar, authorDetails);

    card.append(product, quote);
    if (Array.isArray(review.photos) && review.photos.length > 0) {
        const photoGallery = document.createElement('div');
        photoGallery.className = 'customer-review-photos mb-3';

        review.photos.forEach((photo) => {
            if (!photo.blob || typeof photo.blob.size !== 'number') {
                throw new Error('Salah satu foto ulasan tidak dapat dibaca dari penyimpanan lokal.');
            }
            const imageUrl = URL.createObjectURL(photo.blob);
            customerReviewImageUrls.push(imageUrl);
            photoGallery.appendChild(createReviewPhotoButton(imageUrl, `Foto produk dari ulasan ${review.name}`, photo.name));
        });

        card.appendChild(photoGallery);
    }
    card.appendChild(author);
    column.appendChild(card);
    return column;
}

function createManagedReviewCard(review) {
    const column = document.createElement('article');
    column.className = 'col-12';

    const card = document.createElement('div');
    card.className = 'review-card review-manage-card';

    const heading = document.createElement('div');
    heading.className = 'd-flex flex-column flex-sm-row justify-content-between align-items-sm-start gap-3 mb-3';

    const details = document.createElement('div');
    const product = document.createElement('h3');
    product.className = 'h5 fw-bold mb-1';
    const products = getReviewProducts(review);
    product.textContent = products.join(' · ') || review.product;

    const rating = document.createElement('div');
    rating.className = 'review-rating';
    rating.setAttribute('role', 'img');
    rating.setAttribute('aria-label', `Rating ${review.rating} dari 5 bintang`);
    const stars = document.createElement('span');
    stars.setAttribute('aria-hidden', 'true');
    stars.textContent = `${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}`;
    const ratingValue = document.createElement('strong');
    ratingValue.textContent = `${Number(review.rating).toFixed(1)}`;
    rating.append(stars, ratingValue);
    details.append(product, rating);

    const actions = document.createElement('div');
    actions.className = 'review-manage-actions d-flex flex-wrap gap-2';

    const editButton = document.createElement('button');
    editButton.type = 'button';
    editButton.className = 'btn btn-sm btn-outline-success';
    editButton.dataset.reviewAction = 'edit';
    editButton.dataset.reviewId = String(review.id);
    editButton.setAttribute('aria-label', `Edit ulasan untuk ${products.join(', ') || review.product}`);
    editButton.innerHTML = '<i class="fa-solid fa-pen-to-square me-1" aria-hidden="true"></i>Edit';

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'btn btn-sm btn-outline-danger';
    deleteButton.dataset.reviewAction = 'delete';
    deleteButton.dataset.reviewId = String(review.id);
    deleteButton.setAttribute('aria-label', `Hapus ulasan untuk ${products.join(', ') || review.product}`);
    deleteButton.innerHTML = '<i class="fa-solid fa-trash me-1" aria-hidden="true"></i>Hapus';
    actions.append(editButton, deleteButton);
    heading.append(details, actions);

    const quote = document.createElement('blockquote');
    quote.className = 'review-quote mb-2';
    quote.textContent = `“${review.message}”`;

    const author = document.createElement('p');
    author.className = 'small text-muted mb-0';
    const reviewDate = review.createdAt ? new Date(review.createdAt).toLocaleDateString('id-ID') : '';
    const photoCount = Array.isArray(review.photos) && review.photos.length ? ` · ${review.photos.length} foto` : '';
    author.textContent = `${review.name}${reviewDate ? ` · ${reviewDate}` : ''}${photoCount}`;

    card.append(heading, quote, author);
    column.appendChild(card);
    return column;
}

async function renderManagedReviews() {
    const container = document.getElementById('managedCustomerReviews');
    if (!container) {
        return;
    }

    try {
        const reviews = await loadCustomerReviews();
        container.replaceChildren();

        if (reviews.length === 0) {
            const emptyMessage = document.createElement('p');
            emptyMessage.className = 'col-12 text-muted small mb-0';
            emptyMessage.textContent = 'Belum ada ulasan yang tersimpan di browser ini.';
            container.appendChild(emptyMessage);
            return;
        }

        reviews.forEach((review) => {
            container.appendChild(createManagedReviewCard(review));
        });
    } catch (error) {
        console.error('Gagal memuat ulasan untuk dikelola:', error);
        container.replaceChildren();
        const errorMessage = document.createElement('p');
        errorMessage.className = 'col-12 text-danger small mb-0';
        errorMessage.textContent = `Ulasan gagal dimuat: ${error.message}`;
        container.appendChild(errorMessage);
    }
}

async function renderCustomerReviews() {
    const container = document.getElementById('customerReviewCards');
    if (!container) {
        return;
    }

    try {
        const reviews = await loadCustomerReviews();
        container.replaceChildren();

        if (reviews.length === 0) {
            const emptyMessage = document.createElement('p');
            emptyMessage.className = 'col-12 text-muted small mb-0';
            emptyMessage.textContent = 'Belum ada ulasan yang diunggah dari browser ini.';
            container.appendChild(emptyMessage);
            return;
        }

        reviews.forEach((review) => {
            container.appendChild(createCustomerReviewCard(review));
        });
    } catch (error) {
        console.error('Gagal memuat ulasan lokal:', error);
        container.replaceChildren();
        const errorMessage = document.createElement('p');
        errorMessage.className = 'col-12 text-danger small mb-0';
        errorMessage.textContent = `Ulasan lokal gagal dimuat: ${error.message}`;
        container.appendChild(errorMessage);
    }
}

function initializeReviewForm() {
    const form = document.getElementById('customerReviewForm');
    if (!form) {
        return;
    }

    const photoInput = document.getElementById('review-photos');
    const photoPreview = document.getElementById('reviewPhotoPreview');
    const photoError = document.getElementById('review-photo-error');
    const photoHelp = document.getElementById('review-photo-help');
    const ratingHelp = document.getElementById('review-rating-help');
    const productChoices = Array.from(form.querySelectorAll('input[name="review-product"]'));
    const productHelp = document.getElementById('review-products-help');
    const ratingInputs = Array.from(form.querySelectorAll('input[name="review-rating"]'));
    const ratingPicker = document.getElementById('reviewStarPicker');
    const submitButton = document.getElementById('uploadReviewButton');
    const cancelEditButton = document.getElementById('cancelReviewEditButton');
    const submitStatus = document.getElementById('review-submit-status');
    const catalogLink = document.getElementById('viewCustomerReviewsLink');
    const managedReviewsContainer = document.getElementById('managedCustomerReviews');
    const managementStatus = document.getElementById('review-management-status');

    function resetReviewForm() {
        editingCustomerReview = null;
        form.reset();
        photoInput.value = '';
        clearReviewPhotoPreviews(photoPreview);
        photoError.textContent = '';
        photoHelp.textContent = 'Foto akan disimpan lokal bersama ulasan. Maksimal 3 foto, masing-masing 5 MB.';
        productHelp.className = 'form-text mb-0';
        productHelp.textContent = 'Pilih satu atau beberapa produk.';
        updateReviewProductOptions();
        ratingHelp.textContent = 'Pilih bintang sesuai pengalamanmu.';
        updateReviewStars(ratingInputs);
        submitButton.innerHTML = '<i class="fa-solid fa-cloud-arrow-up me-2" aria-hidden="true"></i>Upload Ulasan';
        cancelEditButton.hidden = true;
        catalogLink.hidden = true;
    }

    function updateReviewProductOptions() {
        productChoices.forEach((input) => {
            input.closest('.review-product-option').classList.toggle('is-selected', input.checked);
        });
    }

    photoInput.addEventListener('change', () => {
        renderReviewPhotoPreviews(photoInput, photoPreview, photoError);
        submitStatus.textContent = '';
    });

    cancelEditButton.addEventListener('click', () => {
        resetReviewForm();
        submitStatus.className = 'review-upload-status small mt-3 mb-2';
        submitStatus.textContent = 'Perubahan dibatalkan.';
    });

    productChoices.forEach((input) => {
        input.addEventListener('change', () => {
            updateReviewProductOptions();
            productHelp.className = 'form-text mb-0';
            productHelp.textContent = 'Pilih satu atau beberapa produk.';
        });
    });

    managedReviewsContainer.addEventListener('click', async (event) => {
        const target = event.target instanceof Element ? event.target.closest('button[data-review-action]') : null;
        if (!target || !managedReviewsContainer.contains(target)) {
            return;
        }

        const reviewId = Number(target.dataset.reviewId);
        let reviews;
        try {
            reviews = await loadCustomerReviews();
        } catch (error) {
            console.error('Gagal membaca ulasan untuk dikelola:', error);
            managementStatus.className = 'small mb-3 text-danger';
            managementStatus.textContent = `Ulasan gagal dibaca: ${error.message}`;
            return;
        }
        const review = reviews.find((item) => item.id === reviewId);
        if (!review) {
            managementStatus.className = 'small mb-3 text-danger';
            managementStatus.textContent = 'Ulasan tidak ditemukan. Muat ulang halaman lalu coba lagi.';
            await renderManagedReviews();
            return;
        }

        if (target.dataset.reviewAction === 'edit') {
            const products = getReviewProducts(review);
            editingCustomerReview = review;
            document.getElementById('review-customer-name').value = review.name;
            productChoices.forEach((input) => {
                input.checked = products.includes(input.value);
            });
            updateReviewProductOptions();
            document.getElementById('review-message').value = review.message;
            photoInput.value = '';
            clearReviewPhotoPreviews(photoPreview);
            photoError.textContent = '';
            photoHelp.textContent = Array.isArray(review.photos) && review.photos.length > 0
                ? `${review.photos.length} foto lama akan dipertahankan jika tidak memilih foto pengganti.`
                : 'Ulasan ini tidak memiliki foto. Foto baru bersifat opsional.';
            const selectedRating = ratingInputs.find((input) => Number(input.value) === Number(review.rating));
            if (selectedRating) {
                selectedRating.checked = true;
            }
            document.getElementById('review-received-confirmation').checked = true;
            ratingHelp.textContent = `Rating dipilih: ${review.rating} dari 5 bintang.`;
            updateReviewStars(ratingInputs);
            submitButton.innerHTML = '<i class="fa-solid fa-floppy-disk me-2" aria-hidden="true"></i>Simpan Perubahan';
            cancelEditButton.hidden = false;
            catalogLink.hidden = true;
            submitStatus.className = 'review-upload-status small mt-3 mb-2';
            submitStatus.textContent = `Sedang mengedit ulasan untuk ${products.join(', ')}.`;
            managementStatus.textContent = '';
            document.getElementById('tulis-ulasan').scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }

        if (target.dataset.reviewAction !== 'delete') {
            return;
        }

        const reviewProducts = getReviewProducts(review);
        if (!window.confirm(`Hapus ulasan untuk "${reviewProducts.join(', ') || review.product}"? Ulasan ini tidak dapat dipulihkan.`)) {
            return;
        }

        try {
            await deleteCustomerReview(reviewId);
            if (editingCustomerReview && editingCustomerReview.id === reviewId) {
                resetReviewForm();
            }
            await renderManagedReviews();
            await renderCustomerReviews();
            managementStatus.className = 'small mb-3 text-success';
            managementStatus.textContent = 'Ulasan berhasil dihapus.';
        } catch (error) {
            console.error('Gagal menghapus ulasan:', error);
            managementStatus.className = 'small mb-3 text-danger';
            managementStatus.textContent = `Ulasan gagal dihapus: ${error.message}`;
        }
    });

    ratingInputs.forEach((input) => {
        input.addEventListener('change', () => {
            const rating = Number(input.value);
            ratingHelp.textContent = `Rating dipilih: ${rating} dari 5 bintang.`;
            updateReviewStars(ratingInputs);
        });
        input.closest('.review-star').addEventListener('mouseenter', () => {
            updateReviewStars(ratingInputs, Number(input.value));
        });
    });

    ratingPicker.addEventListener('mouseleave', () => {
        updateReviewStars(ratingInputs);
    });

    ratingPicker.addEventListener('focusout', (event) => {
        if (!ratingPicker.contains(event.relatedTarget)) {
            updateReviewStars(ratingInputs);
        }
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const photos = Array.from(photoInput.files);
        const hasInvalidPhoto = photos.some((file) => !file.type.startsWith('image/') || file.size > REVIEW_MAX_PHOTO_SIZE);

        if (photos.length > REVIEW_MAX_PHOTOS || hasInvalidPhoto) {
            photoError.textContent = 'Pilih maksimal 3 foto dan pastikan ukuran setiap foto tidak lebih dari 5 MB.';
            return;
        }

        const selectedRating = form.querySelector('input[name="review-rating"]:checked');
        if (!selectedRating) {
            ratingHelp.textContent = 'Pilih rating bintang sebelum mengunggah ulasan.';
            return;
        }

        const photosToSave = photos.length > 0
            ? photos.map((file) => ({ name: file.name, blob: file }))
            : editingCustomerReview && Array.isArray(editingCustomerReview.photos)
                ? editingCustomerReview.photos
                : [];
        const isEditing = editingCustomerReview !== null;
        const selectedProducts = productChoices.filter((input) => input.checked).map((input) => input.value);
        if (selectedProducts.length === 0) {
            productHelp.className = 'form-text mb-0 text-danger';
            productHelp.textContent = 'Pilih minimal satu produk yang diulas.';
            return;
        }
        const review = {
            name: document.getElementById('review-customer-name').value.trim(),
            product: selectedProducts[0],
            products: selectedProducts,
            rating: Number(selectedRating.value),
            message: document.getElementById('review-message').value.trim(),
            createdAt: isEditing ? editingCustomerReview.createdAt : new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            photos: photosToSave
        };
        if (isEditing) {
            review.id = editingCustomerReview.id;
        }

        if (!review.name || !review.product || !review.message) {
            submitStatus.className = 'review-upload-status small mt-3 mb-2 text-danger';
            submitStatus.textContent = 'Lengkapi nama, produk, dan ulasan sebelum mengunggah.';
            return;
        }

        submitButton.disabled = true;
        submitStatus.className = 'review-upload-status small mt-3 mb-2';
        submitStatus.textContent = isEditing ? 'Menyimpan perubahan ulasan...' : 'Menyimpan ulasan di browser ini...';
        catalogLink.hidden = true;

        try {
            await saveCustomerReview(review);
            await renderManagedReviews();
            await renderCustomerReviews();
            resetReviewForm();
            submitStatus.className = 'review-upload-status small mt-3 mb-2 text-success';
            submitStatus.textContent = isEditing
                ? 'Perubahan ulasan berhasil disimpan dan akan tampil di katalog pada browser ini.'
                : 'Ulasan berhasil diunggah dan akan tampil di katalog pada browser ini.';
            catalogLink.hidden = false;
            managementStatus.className = 'small mb-3 text-success';
            managementStatus.textContent = isEditing ? 'Perubahan ulasan berhasil disimpan.' : 'Ulasan berhasil ditambahkan.';
        } catch (error) {
            console.error('Gagal menyimpan ulasan:', error);
            submitStatus.className = 'review-upload-status small mt-3 mb-2 text-danger';
            submitStatus.textContent = `Ulasan gagal disimpan: ${error.message}`;
        } finally {
            submitButton.disabled = false;
        }
    });
}

window.addEventListener('pagehide', () => {
    customerReviewImageUrls.forEach((url) => URL.revokeObjectURL(url));
});

initializeReviewPhotoViewer();
initializeReviewForm();
renderCustomerReviews();
renderManagedReviews();
