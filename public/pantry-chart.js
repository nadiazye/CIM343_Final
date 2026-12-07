(function () {
    var tag = document.currentScript;
    var labels = JSON.parse(tag.dataset.labels);
    var values = JSON.parse(tag.dataset.values);
    window.addEventListener('load', function () {
      new Chart(document.getElementById('cat-chart'), {
        type: 'doughnut',
        data: { labels: labels, datasets: [{ data: values }] },
        options: { plugins: { legend: { position: 'bottom' } } }
      });
    });
  })();
  